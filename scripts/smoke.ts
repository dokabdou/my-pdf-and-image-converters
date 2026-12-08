/**
 * End-to-end smoke test for every tool. Requires the API server to be running.
 *
 *   npm run dev:server   # or npm start
 *   npx tsx scripts/smoke.ts
 */
import fsp from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import sharp from "sharp";

const BASE = process.env.DOKUMENTS_URL ?? "http://127.0.0.1:8787";
const FIXTURES = path.resolve("tests/fixtures");
const OUTPUT = path.resolve(".data/smoke");

interface ApiFile {
  id: string;
  name: string;
  ext: string;
  kind: string;
}
interface ApiJob {
  id: string;
  status: "queued" | "running" | "done" | "error";
  progress: number;
  stage?: string;
  summary?: string;
  error?: { code: string; message: string };
  outputs: Array<{ id: string; name: string; size: number; mime: string }>;
  meta?: Record<string, unknown>;
}

const results: Array<{ tool: string; ok: boolean; detail: string; ms: number }> = [];

async function upload(paths: string[]): Promise<ApiFile[]> {
  const form = new FormData();
  for (const filePath of paths) {
    const data = await fsp.readFile(filePath);
    form.append("files", new Blob([data]), path.basename(filePath));
  }
  const response = await fetch(`${BASE}/api/upload`, { method: "POST", body: form });
  if (!response.ok) throw new Error(`upload ${response.status}: ${await response.text()}`);
  const payload = (await response.json()) as { files: ApiFile[] };
  return payload.files;
}

async function runTool(
  tool: string,
  fileIds: string[],
  options: Record<string, unknown> = {},
  extras: Record<string, string> = {},
): Promise<{ job: ApiJob; buffer: Buffer; name: string }> {
  const response = await fetch(`${BASE}/api/tools/${tool}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files: fileIds, options, extras }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${tool} rejected: ${text}`);
  }
  const { jobId } = (await response.json()) as { jobId: string };

  const started = Date.now();
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const status = (await (await fetch(`${BASE}/api/jobs/${jobId}`)).json()) as ApiJob;
    if (status.status === "error") {
      throw new Error(`${tool} failed: ${status.error?.code} ${status.error?.message}`);
    }
    if (status.status === "done") {
      if (status.outputs.length === 0) throw new Error(`${tool} produced no output`);
      const output = status.outputs[0];
      const file = await fetch(`${BASE}/api/jobs/${jobId}/files/${output.id}`);
      if (!file.ok) throw new Error(`${tool} download failed: ${file.status}`);
      return { job: status, buffer: Buffer.from(await file.arrayBuffer()), name: output.name };
    }
    if (Date.now() - started > 240_000) throw new Error(`${tool} timed out`);
  }
}

async function unzipEntry(buffer: Buffer, extension: string): Promise<{ name: string; data: Buffer }> {
  const zip = await JSZip.loadAsync(buffer);
  const name = Object.keys(zip.files).find((entry) => entry.toLowerCase().endsWith(extension));
  if (!name) throw new Error(`no .${extension} inside archive (${Object.keys(zip.files).join(", ")})`);
  return { name, data: await zip.files[name].async("nodebuffer") };
}

async function pdfPageCount(buffer: Buffer): Promise<number> {
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const document = await PDFDocument.load(buffer, { updateMetadata: false });
  return document.getPageCount();
}

async function test(name: string, task: () => Promise<string>): Promise<void> {
  const started = Date.now();
  try {
    const detail = await task();
    results.push({ tool: name, ok: true, detail, ms: Date.now() - started });
    console.log(`✓ ${name.padEnd(22)} ${detail}`);
  } catch (error) {
    results.push({ tool: name, ok: false, detail: String((error as Error).message), ms: Date.now() - started });
    console.log(`✗ ${name.padEnd(22)} ${(error as Error).message}`);
  }
}

async function main(): Promise<void> {
  await fsp.mkdir(OUTPUT, { recursive: true });
  const health = await fetch(`${BASE}/api/health`).catch(() => null);
  if (!health?.ok) throw new Error(`API not reachable on ${BASE}`);

  const [textPdf] = await upload([path.join(FIXTURES, "sample-text.pdf")]);
  const [imagePdf] = await upload([path.join(FIXTURES, "sample-image.pdf")]);
  const [textPdfCopy] = await upload([path.join(FIXTURES, "sample-text.pdf")]);
  const [logo] = await upload([path.join(FIXTURES, "logo.png")]);
  const [photo] = await upload([path.join(FIXTURES, "photo.jpg")]);
  const [webp] = await upload([path.join(FIXTURES, "photo.webp")]);
  const [tiff] = await upload([path.join(FIXTURES, "photo.tiff")]);
  const [svg] = await upload([path.join(FIXTURES, "vector.svg")]);
  const [transparent] = await upload([path.join(FIXTURES, "transparent.png")]);

  let mergedPdf: Buffer | null = null;
  let docx: Buffer | null = null;
  let xlsx: Buffer | null = null;
  let pptx: Buffer | null = null;
  let protectedPdf: Buffer | null = null;

  await test("previews", async () => {
    const thumb = await fetch(`${BASE}/api/files/${textPdf.id}/thumb?page=2&width=300`);
    if (!thumb.ok) throw new Error(`thumb ${thumb.status}`);
    if (!String(thumb.headers.get("content-type")).includes("image/jpeg")) throw new Error("wrong content type");
    const data = Buffer.from(await thumb.arrayBuffer());
    const meta = await sharp(data).metadata();
    if (meta.format !== "jpeg" || Math.max(meta.width ?? 0, meta.height ?? 0) < 250) {
      throw new Error(`bad thumb ${meta.width}x${meta.height}`);
    }
    const pages = (await (await fetch(`${BASE}/api/files/${textPdf.id}/pages`)).json()) as { count: number };
    if (pages.count !== 3) throw new Error(`pages ${pages.count}`);
    return `${meta.width}×${meta.height} miniature, ${pages.count} pages indexées`;
  });

  await test("merge", async () => {
    const { job, buffer, name } = await runTool("merge", [textPdf.id, imagePdf.id], { bookmarks: "file" });
    mergedPdf = buffer;
    await fsp.writeFile(path.join(OUTPUT, name), buffer);
    const pages = await pdfPageCount(buffer);
    if (pages !== 5) throw new Error(`expected 5 pages, got ${pages}`);
    return `${pages} pages · ${job.summary}`;
  });

  await test("split", async () => {
    const { buffer, name } = await runTool("split", [textPdf.id], { mode: "ranges", ranges: "1-2,3" });
    await fsp.writeFile(path.join(OUTPUT, name), buffer);
    const zip = await JSZip.loadAsync(buffer);
    const pdfs = Object.keys(zip.files).filter((entry) => entry.endsWith(".pdf"));
    if (pdfs.length !== 2) throw new Error(`expected 2 files, got ${pdfs.length}`);
    return `${pdfs.length} fichiers`;
  });

  await test("organize", async () => {
    const { buffer } = await runTool("organize", [textPdf.id], {
      pages: [
        { index: 2, rotate: 90 },
        { index: 0, rotate: 0 },
        { index: 1, rotate: 0 },
      ],
    });
    const pages = await pdfPageCount(buffer);
    if (pages !== 3) throw new Error(`expected 3 pages, got ${pages}`);
    return `${pages} pages réordonnées`;
  });

  await test("extract-pages", async () => {
    const { buffer } = await runTool("extract-pages", [textPdf.id], { ranges: "3,1", separate: false });
    const pages = await pdfPageCount(buffer);
    if (pages !== 2) throw new Error(`expected 2 pages, got ${pages}`);
    return `${pages} pages`;
  });

  await test("rotate", async () => {
    const { buffer } = await runTool("rotate", [textPdf.id], { angle: "90", ranges: "1" });
    return `${await pdfPageCount(buffer)} pages pivotées`;
  });

  await test("crop", async () => {
    const { buffer } = await runTool("crop", [textPdf.id], { top: 5, right: 5, bottom: 5, left: 5, autoTrim: true });
    return `${await pdfPageCount(buffer)} pages rognées`;
  });

  await test("nup", async () => {
    const { buffer } = await runTool("nup", [textPdf.id], { perSheet: "4", pageSize: "a4", borders: true });
    const pages = await pdfPageCount(buffer);
    if (pages !== 1) throw new Error(`expected 1 sheet, got ${pages}`);
    return `${pages} feuille`;
  });

  await test("compare", async () => {
    const { job, buffer } = await runTool("compare", [textPdf.id, imagePdf.id], { layout: "side", dpi: 90 });
    const pages = await pdfPageCount(buffer);
    if (pages !== 3) throw new Error(`expected 3 report pages, got ${pages}`);
    return `${pages} pages · ${job.meta?.changedPages} modifiées`;
  });

  await test("compress", async () => {
    const original = (await fsp.stat(path.join(FIXTURES, "sample-image.pdf"))).size;
    const results: string[] = [];
    for (const level of ["light", "recommended", "extreme"]) {
      const { job, buffer } = await runTool("compress", [imagePdf.id], { level });
      if (buffer.length >= original) {
        throw new Error(`${level}: ${original} → ${buffer.length} o (no reduction)`);
      }
      results.push(`${level} ${buffer.length} o · ${job.summary}`);
    }
    return results.join(" | ");
  });

  await test("repair", async () => {
    const { buffer } = await runTool("repair", [textPdf.id], {});
    return `${await pdfPageCount(buffer)} pages`;
  });

  await test("pdf-to-jpg", async () => {
    const { buffer } = await runTool("pdf-to-jpg", [textPdf.id], { dpi: 90, quality: 85 });
    const zip = await JSZip.loadAsync(buffer);
    const images = Object.keys(zip.files).filter((entry) => entry.endsWith(".jpg"));
    if (images.length !== 3) throw new Error(`expected 3 jpgs, got ${images.length}`);
    return `${images.length} JPG`;
  });

  await test("pdf-to-png", async () => {
    const { buffer } = await runTool("pdf-to-png", [textPdf.id], { dpi: 100, transparent: false });
    const zip = await JSZip.loadAsync(buffer);
    const images = Object.keys(zip.files).filter((entry) => entry.endsWith(".png"));
    return `${images.length} PNG`;
  });

  await test("pdf-to-image", async () => {
    const { buffer } = await runTool("pdf-to-image", [textPdf.id], { format: "webp", dpi: 90, quality: 80 });
    const zip = await JSZip.loadAsync(buffer);
    const images = Object.keys(zip.files).filter((entry) => entry.endsWith(".webp"));
    if (images.length !== 3) throw new Error(`expected 3 webp, got ${images.length}`);
    const data = await zip.files[images[0]].async("nodebuffer");
    const meta = await sharp(data).metadata();
    if (meta.format !== "webp") throw new Error(`unexpected ${meta.format}`);
    return `${images.length} WEBP`;
  });

  await test("pdf-to-word", async () => {
    const { buffer, name } = await runTool("pdf-to-word", [textPdf.id], { images: true, columns: true });
    docx = buffer;
    await fsp.writeFile(path.join(OUTPUT, name), buffer);
    if (buffer.length < 2000) throw new Error("docx too small");
    const zip = await JSZip.loadAsync(buffer);
    if (!zip.file("word/document.xml")) throw new Error("missing document.xml");
    const xml = await zip.file("word/document.xml")!.async("string");
    if (!xml.includes("Rapport")) throw new Error("text missing from docx");
    if (!xml.includes("Chiffre d")) throw new Error("table content missing from docx");
    return `${buffer.length} o`;
  });

  await test("pdf-to-excel", async () => {
    const { buffer, name } = await runTool("pdf-to-excel", [textPdf.id], { sheetPerPage: true, headers: true });
    xlsx = buffer;
    await fsp.writeFile(path.join(OUTPUT, name), buffer);
    const zip = await JSZip.loadAsync(buffer);
    const sheets = Object.keys(zip.files).filter((entry) => entry.startsWith("xl/worksheets/"));
    const shared = zip.file("xl/sharedStrings.xml");
    const strings = shared ? await shared.async("string") : "";
    const sheetXml = (
      await Promise.all(sheets.map((entry) => zip.file(entry)!.async("string")))
    ).join("");
    if (!strings.includes("Trimestre") && !sheetXml.includes("Trimestre")) {
      throw new Error("table text missing");
    }
    return `${sheets.length} feuilles`;
  });

  await test("pdf-to-pptx", async () => {
    const { buffer, name } = await runTool("pdf-to-pptx", [textPdf.id], { quality: "standard" });
    pptx = buffer;
    await fsp.writeFile(path.join(OUTPUT, name), buffer);
    const zip = await JSZip.loadAsync(buffer);
    const slides = Object.keys(zip.files).filter((entry) => /^ppt\/slides\/slide\d+\.xml$/.test(entry));
    if (slides.length !== 3) throw new Error(`expected 3 slides, got ${slides.length}`);
    return `${slides.length} diapositives`;
  });

  await test("pdf-to-markdown", async () => {
    const { buffer, name } = await runTool("pdf-to-markdown", [textPdf.id], { pageMarkers: true });
    await fsp.writeFile(path.join(OUTPUT, name), buffer);
    const source = name.endsWith(".zip") ? (await unzipEntry(buffer, ".md")).data : buffer;
    const markdown = source.toString("utf8");
    if (!markdown.includes("# Rapport")) throw new Error("heading missing");
    if (!markdown.includes("| Trimestre")) throw new Error("table missing");
    return `${markdown.split("\n").length} lignes`;
  });

  await test("pdf-to-html", async () => {
    const { buffer, name } = await runTool("pdf-to-html", [textPdf.id], { singleFile: true });
    await fsp.writeFile(path.join(OUTPUT, name), buffer);
    const html = buffer.toString("utf8");
    if (!html.includes("Rapport annuel 2025")) throw new Error("text missing");
    return `${html.length} o`;
  });

  await test("pdf-to-text", async () => {
    const { buffer } = await runTool("pdf-to-text", [textPdf.id], { layout: "preserve" });
    const text = buffer.toString("utf8");
    if (!text.includes("Rapport annuel")) throw new Error("text missing");
    return `${text.split("\n").length} lignes`;
  });

  await test("image-to-pdf", async () => {
    const { buffer } = await runTool("image-to-pdf", [logo.id, transparent.id, photo.id], {
      pageSize: "a4",
      fit: "contain",
      margin: 10,
    });
    const pages = await pdfPageCount(buffer);
    if (pages !== 3) throw new Error(`expected 3 pages, got ${pages}`);
    return `${pages} pages A4`;
  });

  await test("word-to-pdf", async () => {
    if (!docx) throw new Error("docx missing");
    const [uploaded] = await upload([await writeTemp("roundtrip.docx", docx)]);
    const { buffer } = await runTool("word-to-pdf", [uploaded.id], { pageSize: "a4", margin: 18 });
    const pages = await pdfPageCount(buffer);
    return `${pages} pages`;
  });

  await test("excel-to-pdf", async () => {
    if (!xlsx) throw new Error("xlsx missing");
    const [uploaded] = await upload([await writeTemp("roundtrip.xlsx", xlsx)]);
    const { buffer } = await runTool("excel-to-pdf", [uploaded.id], { orientation: "landscape", grid: true });
    return `${await pdfPageCount(buffer)} pages`;
  });

  await test("ppt-to-pdf", async () => {
    if (!pptx) throw new Error("pptx missing");
    const [uploaded] = await upload([await writeTemp("roundtrip.pptx", pptx)]);
    const { buffer } = await runTool("ppt-to-pdf", [uploaded.id], { orientation: "landscape" });
    const pages = await pdfPageCount(buffer);
    return `${pages} pages`;
  });

  await test("markdown-to-pdf", async () => {
    const markdown = ["# Titre", "", "Un paragraphe **gras**.", "", "- un", "- deux", ""].join("\n");
    const [uploaded] = await upload([await writeTemp("note.md", Buffer.from(markdown))]);
    const { buffer } = await runTool("markdown-to-pdf", [uploaded.id], { pageSize: "a4", toc: true });
    return `${await pdfPageCount(buffer)} pages`;
  });

  await test("html-to-pdf", async () => {
    const { buffer } = await runTool("html-to-pdf", [], {
      source: "html",
      html: "<h1>Bonjour Dok-uments</h1><p>Ceci est un test d'impression.</p>",
      pageSize: "a4",
      orientation: "portrait",
    });
    const pages = await pdfPageCount(buffer);
    if (pages < 1) throw new Error("empty pdf");
    return `${pages} pages`;
  });

  await test("watermark", async () => {
    const { buffer } = await runTool("watermark", [textPdf.id], {
      mode: "text",
      text: "CONFIDENTIEL",
      opacity: 25,
      size: 42,
      color: "#e0342b",
      rotation: 45,
      layout: "center",
    });
    return `${await pdfPageCount(buffer)} pages filigranées`;
  });

  await test("watermark-image", async () => {
    const { buffer } = await runTool("watermark", [textPdf.id], {
      mode: "image",
      opacity: 50,
      size: 40,
      layout: "center",
    }, { image: logo.id });
    return `${await pdfPageCount(buffer)} pages`;
  });

  await test("page-numbers", async () => {
    const { buffer } = await runTool("page-numbers", [textPdf.id], {
      position: "bottom-center",
      pattern: "Page {%p} / {%n}",
      size: 11,
      color: "#333333",
      startAt: 1,
    });
    return `${await pdfPageCount(buffer)} pages numérotées`;
  });

  await test("edit-pdf", async () => {
    const { buffer } = await runTool("edit-pdf", [textPdf.id], {
      ops: [
        { type: "text", page: 0, x: 0.1, y: 0.08, width: 0.5, height: 0.05, text: "Ajout Dok-uments", size: 18, color: "#e0342b" },
        { type: "rect", page: 0, x: 0.1, y: 0.3, width: 0.3, height: 0.08, color: "#f2b134", opacity: 0.5 },
        { type: "highlight", page: 0, x: 0.1, y: 0.45, width: 0.4, height: 0.04 },
        { type: "line", page: 1, x: 0.1, y: 0.2, x2: 0.6, y2: 0.25, color: "#101014", thickness: 2 },
        { type: "image", page: 1, x: 0.6, y: 0.6, width: 0.2, height: 0.12, fileId: logo.id },
      ],
    });
    return `${await pdfPageCount(buffer)} pages modifiées`;
  });

  await test("sign", async () => {
    const { buffer } = await runTool("sign", [textPdf.id], { page: 1, x: 0.55, y: 0.75, width: 0.28 }, { signature: logo.id });
    return `${await pdfPageCount(buffer)} pages signées`;
  });

  await test("redact", async () => {
    const { buffer } = await runTool("redact", [textPdf.id], {
      color: "#101014",
      dpi: 150,
      ops: [{ type: "rect", page: 0, x: 0.1, y: 0.2, width: 0.5, height: 0.06 }],
    });
    const pages = await pdfPageCount(buffer);
    if (pages !== 3) throw new Error(`expected 3 pages, got ${pages}`);
    return `${pages} pages censurées`;
  });

  await test("protect", async () => {
    const { buffer } = await runTool("protect", [textPdf.id], {
      userPassword: "secret",
      ownerPassword: "owner",
      permissions: "print",
    });
    protectedPdf = buffer;
    const header = buffer.subarray(0, 1024).toString("latin1");
    if (!header.includes("Encrypt") && !buffer.includes(Buffer.from("/Encrypt"))) {
      // The dictionary may live later in the file; use pdf-lib to confirm.
      const { PDFDocument } = await import("@cantoo/pdf-lib");
      const probe = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
      if (!probe.isEncrypted) throw new Error("not encrypted");
    }
    return `${buffer.length} o`;
  });

  await test("unlock", async () => {
    if (!protectedPdf) throw new Error("protected pdf missing");
    const [uploaded] = await upload([await writeTemp("protected.pdf", protectedPdf)]);
    const { buffer } = await runTool("unlock", [uploaded.id], { password: "secret" });
    const pages = await pdfPageCount(buffer);
    if (pages !== 3) throw new Error(`expected 3 pages, got ${pages}`);
    return `${pages} pages déverrouillées`;
  });

  for (const [label, format] of [
    ["jpg", "jpg"],
    ["png", "png"],
    ["webp", "webp"],
    ["avif", "avif"],
    ["ico", "ico"],
    ["tiff", "tiff"],
    ["gif", "gif"],
    ["bmp", "bmp"],
    ["pdf", "pdf"],
  ] as const) {
    await test(`image-convert:${label}`, async () => {
      const { buffer, name } = await runTool("image-convert", [logo.id], { format, quality: 85, background: "#ffffff" });
      await fsp.writeFile(path.join(OUTPUT, name), buffer);
      if (format === "pdf") {
        return `${await pdfPageCount(buffer)} page PDF`;
      }
      if (format === "ico") {
        if (buffer.subarray(0, 4).toString("hex") !== "00000100") throw new Error("not an ICO file");
        return `${buffer.length} o`;
      }
      if (format === "bmp") {
        if (buffer.subarray(0, 2).toString("ascii") !== "BM") throw new Error("not a BMP file");
        return `${buffer.length} o`;
      }
      const meta = await sharp(buffer).metadata();
      const actual = meta.format === "jpeg" ? "jpg" : meta.format === "heif" ? "avif" : meta.format;
      if (actual !== format) throw new Error(`got ${meta.format}`);
      return `${meta.width}×${meta.height}`;
    });
  }

  await test("image-convert:heic-ish", async () => {
    const { buffer } = await runTool("image-convert", [tiff.id, webp.id, svg.id], { format: "jpg", quality: 80 });
    const zip = await JSZip.loadAsync(buffer);
    const files = Object.keys(zip.files).filter((entry) => entry.endsWith(".jpg"));
    if (files.length !== 3) throw new Error(`expected 3 jpg, got ${files.length}`);
    return `${files.length} JPG depuis TIFF/WEBP/SVG`;
  });

  await test("image-compress:quality", async () => {
    const { buffer } = await runTool("image-compress", [photo.id], { mode: "quality", quality: 45, maxWidth: 800 });
    return `${buffer.length} o`;
  });

  await test("image-compress:target", async () => {
    const { buffer } = await runTool("image-compress", [photo.id], { mode: "target", targetKb: 40, maxWidth: 0 });
    if (buffer.length > 46 * 1024) throw new Error(`still ${buffer.length} bytes`);
    return `${buffer.length} o`;
  });

  await test("image-resize", async () => {
    const { buffer } = await runTool("image-resize", [logo.id], { unit: "pixels", width: 320, height: 0, fit: "inside" });
    const meta = await sharp(buffer).metadata();
    if (meta.width !== 320) throw new Error(`width ${meta.width}`);
    return `${meta.width}×${meta.height}`;
  });

  await test("image-crop", async () => {
    const { buffer } = await runTool("image-crop", [logo.id], { ratio: "1:1", focus: "center" });
    const meta = await sharp(buffer).metadata();
    if (meta.width !== meta.height) throw new Error(`not square: ${meta.width}×${meta.height}`);
    return `${meta.width}×${meta.height}`;
  });

  await test("image-rotate", async () => {
    const { buffer } = await runTool("image-rotate", [logo.id], { angle: "90" });
    const meta = await sharp(buffer).metadata();
    return `${meta.width}×${meta.height}`;
  });

  await test("image-watermark", async () => {
    const { buffer } = await runTool("image-watermark", [photo.id], {
      mode: "text",
      text: "© Dok-uments",
      position: "bottom-right",
      opacity: 55,
      size: 12,
      color: "#ffffff",
    });
    return `${buffer.length} o`;
  });

  await test("favicon", async () => {
    const { buffer } = await runTool("favicon", [logo.id], { background: "#ffffff", round: true });
    const zip = await JSZip.loadAsync(buffer);
    const names = Object.keys(zip.files);
    for (const required of ["favicon.ico", "icon-32.png", "icon-512.png", "apple-touch-icon.png", "site.webmanifest"]) {
      if (!names.includes(required)) throw new Error(`missing ${required}`);
    }
    return `${names.length} fichiers`;
  });

  await test("ocr (attendu: indisponible)", async () => {
    try {
      await runTool("ocr", [textPdf.id], { lang: "fra+eng", output: "pdf" });
    } catch (error) {
      const message = String((error as Error).message);
      if (/tesseract|missing_dependency|Tesseract/i.test(message)) return "désactivé proprement";
      throw error;
    }
    return "OCR exécuté";
  });

  console.log("\n────────────── RÉSUMÉ ──────────────");
  const passed = results.filter((result) => result.ok).length;
  for (const result of results.filter((item) => !item.ok)) {
    console.log(`✗ ${result.tool}: ${result.detail}`);
  }
  console.log(`${passed}/${results.length} tests réussis`);
  if (passed !== results.length) process.exitCode = 1;
}

async function writeTemp(name: string, data: Buffer): Promise<string> {
  const target = path.join(OUTPUT, name);
  await fsp.writeFile(target, data);
  return target;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
