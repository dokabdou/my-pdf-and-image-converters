/** Extra edge-case checks that are not part of the main smoke run. */
import fsp from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import sharp from "sharp";
import { PDFDocument } from "@cantoo/pdf-lib";

const BASE = process.env.DOKUMENTS_URL ?? "http://127.0.0.1:8787";
const OUTPUT = path.resolve(".data/smoke-extra");

async function upload(paths: string[]) {
  const form = new FormData();
  for (const filePath of paths) {
    form.append("files", new Blob([await fsp.readFile(filePath)]), path.basename(filePath));
  }
  const response = await fetch(`${BASE}/api/upload`, { method: "POST", body: form });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()).files as Array<{ id: string; name: string }>;
}

async function run(tool: string, files: string[], options: Record<string, unknown>) {
  const response = await fetch(`${BASE}/api/tools/${tool}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files, options }),
  });
  if (!response.ok) throw new Error(`${tool}: ${await response.text()}`);
  const { jobId } = (await response.json()) as { jobId: string };
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const job = (await (await fetch(`${BASE}/api/jobs/${jobId}`)).json()) as any;
    if (job.status === "error") throw new Error(`${tool}: ${job.error.message}`);
    if (job.status === "done") {
      const output = job.outputs[0];
      const data = Buffer.from(
        await (await fetch(`${BASE}/api/jobs/${jobId}/files/${output.id}`)).arrayBuffer(),
      );
      return { job, data, name: output.name };
    }
  }
}

const checks: Array<[string, () => Promise<string>]> = [];
const [textPdf] = await upload(["tests/fixtures/sample-text.pdf"]);
const [logo] = await upload(["tests/fixtures/logo.png"]);

checks.push([
  "health probes",
  async () => {
    const healthz = await fetch(`${BASE}/healthz`);
    const body = await healthz.text();
    if (!healthz.ok || body.trim() !== "ok") throw new Error(`healthz ${healthz.status} ${body}`);
    const api = (await (await fetch(`${BASE}/api/health`)).json()) as { ok: boolean; version: string };
    if (!api.ok || !api.version) throw new Error("api health invalid");
    return `healthz ok · version ${api.version}`;
  },
]);

checks.push([
  "compare overlay",
  async () => {
    const { data } = await run("compare", [textPdf.id, textPdf.id], { layout: "overlay", dpi: 72 });
    const pages = (await PDFDocument.load(data)).getPageCount();
    if (pages !== 3) throw new Error(`pages ${pages}`);
    return `${pages} pages, aucune différence`;
  },
]);

checks.push([
  "image-convert from pdf",
  async () => {
    const { data } = await run("image-convert", [textPdf.id], { format: "png", quality: 85 });
    const zip = await JSZip.loadAsync(data);
    const pngs = Object.keys(zip.files).filter((entry) => entry.endsWith(".png"));
    if (pngs.length !== 3) throw new Error(`expected 3, got ${pngs.length}`);
    const meta = await sharp(await zip.files[pngs[0]].async("nodebuffer")).metadata();
    if (meta.format !== "png") throw new Error("not png");
    return `${pngs.length} pages → PNG`;
  },
]);

checks.push([
  "html-to-pdf from uploaded file",
  async () => {
    const htmlPath = path.join(OUTPUT, "page.html");
    await fsp.mkdir(OUTPUT, { recursive: true });
    await fsp.writeFile(htmlPath, "<html><body><h1>Fichier HTML</h1><p>Test.</p></body></html>");
    const [uploaded] = await upload([htmlPath]);
    const { data } = await run("html-to-pdf", [uploaded.id], { pageSize: "a5", margin: 10 });
    return `${(await PDFDocument.load(data)).getPageCount()} page A5`;
  },
]);

checks.push([
  "image-to-pdf cover mode",
  async () => {
    const { data } = await run("image-to-pdf", [logo.id], {
      pageSize: "a4",
      fit: "cover",
      margin: 0,
      orientation: "portrait",
    });
    const doc = await PDFDocument.load(data);
    const page = doc.getPage(0);
    const { width, height } = page.getSize();
    if (Math.round(width) !== 595 || Math.round(height) !== 842) {
      throw new Error(`unexpected ${width}x${height}`);
    }
    return `${Math.round(width)}×${Math.round(height)} pt`;
  },
]);

checks.push([
  "split every page",
  async () => {
    const { data } = await run("split", [textPdf.id], { mode: "every", zip: true });
    const zip = await JSZip.loadAsync(data);
    const pdfs = Object.keys(zip.files).filter((entry) => entry.endsWith(".pdf"));
    if (pdfs.length !== 3) throw new Error(`expected 3, got ${pdfs.length}`);
    return `${pdfs.length} fichiers`;
  },
]);

checks.push([
  "watermark tile",
  async () => {
    const { data } = await run("watermark", [textPdf.id], {
      mode: "text",
      text: "BROUILLON",
      layout: "tile",
      size: 20,
      opacity: 20,
      rotation: 30,
    });
    return `${(await PDFDocument.load(data)).getPageCount()} pages`;
  },
]);

checks.push([
  "nup 6-up landscape",
  async () => {
    const { data } = await run("nup", [textPdf.id], { perSheet: "6", pageSize: "a4", landscape: true });
    return `${(await PDFDocument.load(data)).getPageCount()} feuille`;
  },
]);

let failures = 0;
for (const [name, task] of checks) {
  try {
    console.log(`✓ ${name.padEnd(32)} ${await task()}`);
  } catch (error) {
    failures++;
    console.log(`✗ ${name.padEnd(32)} ${(error as Error).message}`);
  }
}
console.log(failures === 0 ? "\nAll extra checks passed" : `\n${failures} extra check(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;
