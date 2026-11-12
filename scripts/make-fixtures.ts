/**
 * Generates the fixtures used by the smoke tests and for manual checks.
 * Run with: npx tsx scripts/make-fixtures.ts
 */
import fsp from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "@cantoo/pdf-lib";
import sharp from "sharp";

const OUT = path.resolve("tests/fixtures");

async function textPdf(): Promise<void> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const page1 = doc.addPage([595.28, 841.89]);
  page1.drawText("Rapport annuel 2025", { x: 56, y: 760, size: 26, font: bold, color: rgb(0.12, 0.12, 0.16) });
  page1.drawText("Synthèse des activités et perspectives", {
    x: 56,
    y: 730,
    size: 13,
    font: regular,
    color: rgb(0.35, 0.35, 0.4),
  });
  page1.drawText("Introduction", { x: 56, y: 690, size: 16, font: bold });
  const lines = [
    "Ce document de démonstration contient du texte, des titres et des tableaux.",
    "Il sert à valider la conversion vers Word, Excel, Markdown et HTML.",
    "Les caractères accentués doivent être conservés : éàùçôï.",
    "",
    "Les résultats de l'année sont en progression constante, portés par",
    "une hausse de la demande et une meilleure efficacité opérationnelle.",
  ];
  let y = 664;
  for (const line of lines) {
    if (line) page1.drawText(line, { x: 56, y, size: 11, font: regular });
    y -= 18;
  }

  const page2 = doc.addPage([595.28, 841.89]);
  page2.drawText("Chiffres clés", { x: 56, y: 760, size: 18, font: bold });
  const rows: Array<[string, string, string]> = [
    ["Trimestre", "Chiffre d'affaires", "Croissance"],
    ["T1", "120 000 €", "4,2 %"],
    ["T2", "138 500 €", "7,8 %"],
    ["T3", "151 200 €", "9,1 %"],
    ["T4", "169 800 €", "12,3 %"],
  ];
  const columns = [56, 240, 420];
  let rowY = 720;
  rows.forEach((row, index) => {
    row.forEach((cell, columnIndex) => {
      page2.drawText(cell, {
        x: columns[columnIndex],
        y: rowY,
        size: index === 0 ? 12 : 11,
        font: index === 0 ? bold : regular,
      });
    });
    rowY -= 24;
  });

  const page3 = doc.addPage([595.28, 841.89]);
  page3.drawText("Illustration", { x: 56, y: 760, size: 18, font: bold });
  const square = await sharp({
    create: { width: 320, height: 180, channels: 3, background: { r: 224, g: 52, b: 43 } },
  })
    .png()
    .toBuffer();
  const image = await doc.embedPng(square);
  page3.drawImage(image, { x: 56, y: 520, width: 320, height: 180 });
  page3.drawText("Figure 1 — Évolution du chiffre d'affaires.", { x: 56, y: 500, size: 10, font: regular });
  page3.drawText("Annexe", { x: 56, y: 440, size: 16, font: bold });
  page3.drawText("Données détaillées disponibles sur demande.", { x: 56, y: 416, size: 11, font: regular });

  for (let index = 0; index < doc.getPageCount(); index++) {
    doc.getPage(index).drawText(`${index + 1} / 3`, {
      x: 280,
      y: 30,
      size: 9,
      font: regular,
      color: rgb(0.4, 0.4, 0.45),
    });
  }

  await fsp.writeFile(path.join(OUT, "sample-text.pdf"), await doc.save());
}

async function imagePdf(): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const png = await sharp({
    create: { width: 600, height: 400, channels: 3, background: { r: 30, g: 60, b: 110 } },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg width="600" height="400"><circle cx="200" cy="200" r="110" fill="#f2b134"/><rect x="330" y="120" width="180" height="160" fill="#4ecdc4"/></svg>`,
        ),
        top: 0,
        left: 0,
      },
    ])
    .png()
    .toBuffer();
  for (let index = 0; index < 2; index++) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawText(`Page image ${index + 1}`, { x: 56, y: 780, size: 20, font });
    const image = await doc.embedPng(png);
    page.drawImage(image, { x: 56, y: 420, width: 483, height: 322 });
  }
  await fsp.writeFile(path.join(OUT, "sample-image.pdf"), await doc.save());
}

async function protectedPdf(): Promise<void> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595.28, 841.89]);
  page.drawText("Document confidentiel — mot de passe : dok-uments", { x: 56, y: 700, size: 14, font });
  doc.encrypt({
    userPassword: "dok-uments",
    ownerPassword: "proprietaire",
    permissions: { printing: "highResolution" },
  });
  await fsp.writeFile(path.join(OUT, "sample-protected.pdf"), await doc.save());
}

async function images(): Promise<void> {
  const base = sharp({
    create: { width: 900, height: 600, channels: 4, background: { r: 245, g: 240, b: 235, alpha: 1 } },
  }).composite([
    {
      input: Buffer.from(
        `<svg width="900" height="600">
           <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#e0342b"/><stop offset="1" stop-color="#7c5cff"/></linearGradient></defs>
           <rect x="80" y="90" width="740" height="420" rx="36" fill="url(#g)"/>
           <text x="450" y="350" font-family="Segoe UI, Arial" font-size="88" font-weight="700" fill="#ffffff" text-anchor="middle">Dok-uments</text>
           <text x="450" y="410" font-family="Segoe UI, Arial" font-size="30" fill="#ffffff" text-anchor="middle">PDF &amp; images</text>
         </svg>`,
      ),
      top: 0,
      left: 0,
    },
  ]);

  await base.clone().png().toFile(path.join(OUT, "logo.png"));
  await base.clone().jpeg({ quality: 92 }).toFile(path.join(OUT, "photo.jpg"));
  await base.clone().webp({ quality: 90 }).toFile(path.join(OUT, "photo.webp"));
  await base.clone().tiff().toFile(path.join(OUT, "photo.tiff"));
  await base.clone().gif().toFile(path.join(OUT, "logo.gif"));
  await fsp.writeFile(
    path.join(OUT, "vector.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
       <rect width="600" height="400" fill="#15161a"/>
       <circle cx="300" cy="200" r="140" fill="none" stroke="#e0342b" stroke-width="18"/>
       <text x="300" y="230" font-family="Segoe UI, Arial" font-size="90" fill="#ffffff" text-anchor="middle">SVG</text>
     </svg>`,
  );
  await fsp.writeFile(
    path.join(OUT, "transparent.png"),
    await sharp({
      create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: Buffer.from(
            `<svg width="400" height="400"><circle cx="200" cy="200" r="160" fill="#e0342b" opacity="0.9"/></svg>`,
          ),
          top: 0,
          left: 0,
        },
      ])
      .png()
      .toBuffer(),
  );
}

async function main(): Promise<void> {
  await fsp.mkdir(OUT, { recursive: true });
  await textPdf();
  await imagePdf();
  await protectedPdf();
  await images();
  console.log("Fixtures written to", OUT);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
