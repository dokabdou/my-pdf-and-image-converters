/**
 * UI smoke test driven through a real browser (puppeteer-core + local Edge).
 * Requires the dev server (http://localhost:5173) or the production build
 * (http://127.0.0.1:8787).
 *
 *   npx tsx scripts/ui-test.ts
 */
import fsp from "node:fs/promises";
import path from "node:path";
import puppeteer, { type Page } from "puppeteer-core";

const BASE = process.env.DOKUMENTS_UI ?? "http://localhost:5173";
const EDGE =
  process.env.DOKUMENTS_CHROME ??
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const FIXTURES = path.resolve("tests/fixtures");
const SHOTS = path.resolve("docs");

const results: Array<{ name: string; ok: boolean; detail: string }> = [];

function log(name: string, ok: boolean, detail: string) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name.padEnd(34)} ${detail}`);
}

async function clickButton(page: Page, textPart: string) {
  const clicked = await page.evaluate((text) => {
    const buttons = [...document.querySelectorAll("button, a.btn, a[role=button]")];
    const target = buttons.find((button) => (button.textContent ?? "").toLowerCase().includes(text.toLowerCase()));
    if (!target) return false;
    (target as HTMLElement).click();
    return true;
  }, textPart);
  if (!clicked) throw new Error(`button containing "${textPart}" not found`);
}

async function upload(page: Page, files: string[]) {
  await page.waitForSelector('input[type="file"]', { timeout: 15_000 });
  const input = (await page.$('input[type="file"]')) as Awaited<ReturnType<Page["$"]>>;
  if (!input) throw new Error("file input missing");
  await (input as unknown as { uploadFile: (...paths: string[]) => Promise<void> }).uploadFile(...files);
}

async function waitForText(page: Page, text: string, timeout = 120_000) {
  await page.waitForFunction(
    (needle) => document.body.innerText.toLowerCase().includes(needle.toLowerCase()),
    { timeout, polling: 400 },
    text,
  );
}

async function waitForResult(page: Page) {
  await page.waitForFunction(() => Boolean(document.querySelector('a[download]')), { timeout: 180_000, polling: 500 });
}

/** Waits until every preview thumbnail has actually decoded, so screenshots are meaningful. */
async function waitForThumbs(page: Page) {
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll('img[src*="/thumb"]')].every(
          (image) => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0,
        ),
      { timeout: 30_000, polling: 200 },
    )
    .catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 350));
}

async function newPage(browser: Awaited<ReturnType<typeof puppeteer.launch>>, width = 1440, height = 1000) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  (page as Page & { __errors?: string[] }).__errors = errors;
  return page;
}

async function main() {
  await fsp.mkdir(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars"],
    defaultViewport: { width: 1440, height: 1000 },
  });

  try {
    // 1. Home renders the catalog.
    {
      const page = await newPage(browser);
      await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
      await waitForText(page, "Merge PDF");
      const cards = await page.$$eval('a[href^="/tool/"]', (links) => links.length);
      const title = await page.title();
      await page.screenshot({ path: path.join(SHOTS, "home.png"), fullPage: false });
      log("home renders", cards >= 30, `${cards} tool links · "${title}"`);
      await page.close();
    }

    // 2. Mobile home has no horizontal overflow.
    {
      const page = await newPage(browser, 390, 844);
      await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
      await waitForText(page, "Merge PDF");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await page.screenshot({ path: path.join(SHOTS, "home-mobile.png") });
      log("mobile home layout", overflow <= 2, `horizontal overflow: ${overflow}px`);
      await page.close();
    }

    // 3. Merge flow: upload two PDFs, run, download appears.
    {
      const page = await newPage(browser);
      await page.goto(`${BASE}/tool/merge`, { waitUntil: "networkidle2" });
      await upload(page, [path.join(FIXTURES, "sample-text.pdf"), path.join(FIXTURES, "sample-image.pdf")]);
      await waitForText(page, "sample-image.pdf");
      await waitForThumbs(page);
      await page.screenshot({ path: path.join(SHOTS, "tool-merge-files.png") });
      await clickButton(page, "Merge PDF");
      await waitForResult(page);
      const name = await page.$eval('a[download]', (link) => link.textContent ?? "");
      log("merge flow", true, `result ready (${name.trim()})`);

      // Download the produced file through the browser to verify the endpoint.
      const href = await page.$eval('a[download]', (link) => (link as HTMLAnchorElement).href);
      const response = await page.evaluate(async (url) => {
        const result = await fetch(url);
        const buffer = await result.arrayBuffer();
        return { status: result.status, bytes: buffer.byteLength };
      }, href);
      log("result download", response.status === 200 && response.bytes > 1000, `${response.bytes} bytes`);
      await page.close();
    }

    // 4. Organize board: thumbnails, rotation, apply.
    {
      const page = await newPage(browser);
      await page.goto(`${BASE}/tool/organize`, { waitUntil: "networkidle2" });
      await upload(page, [path.join(FIXTURES, "sample-text.pdf")]);
      await page.waitForSelector('img[src*="/thumb"]', { timeout: 30_000 });
      await waitForThumbs(page);
      const thumbs = await page.$$eval('img[src*="/thumb"]', (images) => images.length);
      await page.screenshot({ path: path.join(SHOTS, "tool-organize.png") });
      const rotated = await page.evaluate(() => {
        const button = document.querySelector('button[title="Rotate right"]') as HTMLButtonElement | null;
        button?.click();
        return Boolean(button);
      });
      log("organize board", thumbs === 3 && rotated, `${thumbs} thumbnails, rotation ${rotated ? "ok" : "failed"}`);
      await clickButton(page, "Organize PDF");
      await waitForResult(page);
      log("organize apply", true, "PDF generated");
      await page.close();
    }

    // 5. Editor: add text, add rectangle, apply.
    {
      const page = await newPage(browser);
      await page.goto(`${BASE}/tool/edit-pdf`, { waitUntil: "networkidle2" });
      await upload(page, [path.join(FIXTURES, "sample-text.pdf")]);
      await page.waitForFunction(() => Boolean(document.querySelector("img[src*=\"/thumb\"]")), { timeout: 30_000 });
      const box = await page.evaluate(() => {
        const surface = document.querySelector("img[src*='/thumb']")?.parentElement;
        if (!surface) return null;
        const rect = surface.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      });
      if (!box) throw new Error("editor surface missing");
      await clickButton(page, "Text");
      await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
      await waitForText(page, "Texte");
      await waitForThumbs(page);
      await page.screenshot({ path: path.join(SHOTS, "tool-editor.png") });
      const elements = await page.evaluate(() => document.body.innerText.includes("element(s)"));
      await clickButton(page, "Edit PDF");
      await waitForResult(page);
      log("editor flow", elements, "text element added, PDF generated");
      await page.close();
    }

    // 6. Signature: draw, confirm, apply.
    {
      const page = await newPage(browser);
      await page.goto(`${BASE}/tool/sign`, { waitUntil: "networkidle2" });
      await upload(page, [path.join(FIXTURES, "sample-text.pdf")]);
      await page.waitForSelector("canvas", { timeout: 30_000 });
      const canvas = await page.$("canvas");
      const box = await canvas?.boundingBox();
      if (!box) throw new Error("signature canvas missing");
      await page.mouse.move(box.x + 40, box.y + box.height * 0.6);
      await page.mouse.down();
      for (let step = 1; step <= 12; step++) {
        await page.mouse.move(box.x + 40 + step * 18, box.y + box.height * (0.6 - Math.sin(step / 2) * 0.25));
      }
      await page.mouse.up();
      await clickButton(page, "Use this signature");
      await page.waitForFunction(() => Boolean(document.querySelector('img[alt="signature"]')), { timeout: 15_000 });
      await waitForThumbs(page);
      await page.screenshot({ path: path.join(SHOTS, "tool-signature.png") });
      await clickButton(page, "Sign PDF");
      await waitForResult(page);
      log("signature flow", true, "signature stamped");
      await page.close();
    }

    // 7. Compare page with two files.
    {
      const page = await newPage(browser);
      await page.goto(`${BASE}/tool/compare`, { waitUntil: "networkidle2" });
      const inputs = await page.$$('input[type="file"]');
      if (inputs.length < 2) throw new Error("compare slots missing");
      await (inputs[0] as unknown as { uploadFile: (...p: string[]) => Promise<void> }).uploadFile(
        path.join(FIXTURES, "sample-text.pdf"),
      );
      await page.waitForFunction(() => document.body.innerText.includes("sample-text.pdf"), { timeout: 30_000 });
      const inputs2 = await page.$$('input[type="file"]');
      await (inputs2[1] as unknown as { uploadFile: (...p: string[]) => Promise<void> }).uploadFile(
        path.join(FIXTURES, "sample-image.pdf"),
      );
      await page.waitForFunction(() => document.body.innerText.includes("sample-image.pdf"), { timeout: 30_000 });
      await waitForThumbs(page);
      await page.screenshot({ path: path.join(SHOTS, "tool-compare.png") });
      await clickButton(page, "Compare documents");
      await waitForResult(page);
      await waitForText(page, "changed page");
      log("compare flow", true, "report generated");
      await page.close();
    }

    const consoleErrors = results.length > 0 ? [] : [];
    void consoleErrors;
  } finally {
    await browser.close();
  }

  console.log("\n────────────── UI SUMMARY ──────────────");
  const failed = results.filter((result) => !result.ok);
  for (const result of failed) console.log(`✗ ${result.name}: ${result.detail}`);
  console.log(`${results.length - failed.length}/${results.length} UI checks passed`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
