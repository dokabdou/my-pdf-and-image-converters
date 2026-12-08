/**
 * Dok-uments — shared tool catalog.
 *
 * This module is imported by both the server (tool registry) and the client
 * (navigation, cards, forms). It is plain data: no Node or DOM APIs.
 */

export type Locale = "fr" | "en";

export interface LocalizedText {
  fr: string;
  en: string;
}

export type ToolCategory =
  | "organize"
  | "optimize"
  | "convert"
  | "edit"
  | "security"
  | "image";

export type ToolAccent = "pdf" | "image" | "office" | "security";

export interface Choice {
  value: string;
  label: LocalizedText;
}

interface OptionBase {
  id: string;
  label: LocalizedText;
  hint?: LocalizedText;
  visibleIf?: { id: string; in: Array<string | number | boolean> };
}

export type OptionDef =
  | (OptionBase & {
      kind: "select";
      default: string;
      choices: Choice[];
    })
  | (OptionBase & {
      kind: "cards";
      default: string;
      columns?: 1 | 2;
      choices: Array<Choice & { desc?: LocalizedText }>;
    })
  | (OptionBase & { kind: "toggle"; default: boolean })
  | (OptionBase & {
      kind: "text";
      default: string;
      placeholder?: string | LocalizedText;
      multiline?: boolean;
      maxLength?: number;
    })
  | (OptionBase & { kind: "password"; default: string; placeholder?: string | LocalizedText })
  | (OptionBase & {
      kind: "number";
      default: number;
      min?: number;
      max?: number;
      step?: number;
      unit?: string;
    })
  | (OptionBase & {
      kind: "range";
      default: number;
      min: number;
      max: number;
      step?: number;
      unit?: string;
    })
  | (OptionBase & { kind: "color"; default: string })
  | (OptionBase & {
      kind: "pages";
      default: string;
      placeholder?: string | LocalizedText;
    })
  | (OptionBase & {
      kind: "file";
      default: "";
      accept: string;
      purpose: "watermark" | "signature" | "stamp";
    });

export type OptionValues = Record<string, string | number | boolean>;

export type CapabilityKey =
  | "poppler"
  | "magick"
  | "sharp"
  | "chrome"
  | "tesseract";

export interface ToolDef {
  id: string;
  category: ToolCategory;
  icon: string;
  accent: ToolAccent;
  title: LocalizedText;
  blurb: LocalizedText;
  description: LocalizedText;
  badge?: "new" | "beta";
  accept: string[];
  acceptLabel: LocalizedText;
  multiple: boolean;
  minFiles: number;
  maxFiles?: number;
  requires?: CapabilityKey;
  options?: OptionDef[];
  /** Some entries are presets that reuse another tool's engine. */
  engine?: string;
  /** UI variant: generic form, page board, canvas editor, compare view. */
  ui?: "form" | "page-board" | "editor" | "compare" | "signature" | "crop";
  featured?: boolean;
  keywords?: string[];
}

export const CATEGORY_META: Record<
  ToolCategory,
  { label: LocalizedText; description: LocalizedText; icon: string }
> = {
  organize: {
    label: { fr: "Organiser", en: "Organize" },
    description: {
      fr: "Fusionner, diviser, réordonner et recadrer vos pages.",
      en: "Merge, split, reorder and crop your pages.",
    },
    icon: "layout-grid",
  },
  optimize: {
    label: { fr: "Optimiser", en: "Optimize" },
    description: {
      fr: "Réduire le poids, réparer ou rendre vos PDF recherchables.",
      en: "Shrink, repair, or make your PDFs searchable.",
    },
    icon: "gauge",
  },
  convert: {
    label: { fr: "Convertir", en: "Convert" },
    description: {
      fr: "PDF vers Word, Excel, PowerPoint, images… et l'inverse.",
      en: "PDF to Word, Excel, PowerPoint, images… and back.",
    },
    icon: "repeat",
  },
  edit: {
    label: { fr: "Modifier", en: "Edit" },
    description: {
      fr: "Texte, images, signature, filigrane, numéros de pages.",
      en: "Text, images, signatures, watermarks, page numbers.",
    },
    icon: "pen-tool",
  },
  security: {
    label: { fr: "Sécurité", en: "Security" },
    description: {
      fr: "Protéger par mot de passe ou retirer une protection.",
      en: "Password-protect files or remove an existing password.",
    },
    icon: "shield",
  },
  image: {
    label: { fr: "Images", en: "Images" },
    description: {
      fr: "Convertir, compresser, redimensionner : PNG, JPG, ICO, WEBP…",
      en: "Convert, compress, resize: PNG, JPG, ICO, WEBP…",
    },
    icon: "image",
  },
};

const IMAGE_EXTENSIONS = [
  "jpg",
  "jpeg",
  "png",
  "webp",
  "avif",
  "gif",
  "bmp",
  "tif",
  "tiff",
  "ico",
  "heic",
  "heif",
  "svg",
  "jfif",
  "pjpeg",
  "jxl",
  "ppm",
  "tga",
  "eps",
  "psd",
];

const imagesAcceptLabel: LocalizedText = {
  fr: "Images — JPG, PNG, WEBP, AVIF, GIF, BMP, TIFF, HEIC, SVG, ICO…",
  en: "Images — JPG, PNG, WEBP, AVIF, GIF, BMP, TIFF, HEIC, SVG, ICO…",
};

const pdfAcceptLabel: LocalizedText = { fr: "Fichiers PDF", en: "PDF files" };

const IMAGE_FORMAT_CHOICES: Choice[] = [
  { value: "jpg", label: { fr: "JPG / JPEG", en: "JPG / JPEG" } },
  { value: "png", label: { fr: "PNG", en: "PNG" } },
  { value: "webp", label: { fr: "WEBP", en: "WEBP" } },
  { value: "avif", label: { fr: "AVIF", en: "AVIF" } },
  { value: "ico", label: { fr: "ICO (icône Windows)", en: "ICO (Windows icon)" } },
  { value: "tiff", label: { fr: "TIFF", en: "TIFF" } },
  { value: "gif", label: { fr: "GIF", en: "GIF" } },
  { value: "bmp", label: { fr: "BMP", en: "BMP" } },
  { value: "pdf", label: { fr: "PDF (une image par page)", en: "PDF (one image per page)" } },
];

export const TOOLS: ToolDef[] = [
  /* ───────────────────────── Organize ───────────────────────── */
  {
    id: "merge",
    category: "organize",
    icon: "files",
    accent: "pdf",
    title: { fr: "Fusionner PDF", en: "Merge PDF" },
    blurb: {
      fr: "Combinez plusieurs PDF en un seul document, dans l'ordre de votre choix.",
      en: "Combine several PDFs into a single document, in any order.",
    },
    description: {
      fr: "Glissez vos fichiers, réordonnez-les, puis fusionnez. Les signets et les formulaires sont conservés lorsque c'est possible.",
      en: "Drop your files, reorder them, then merge. Bookmarks and forms are preserved when possible.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: true,
    minFiles: 2,
    featured: true,
    options: [
      {
        kind: "select",
        id: "bookmarks",
        label: { fr: "Signets", en: "Bookmarks" },
        hint: {
          fr: "Ajoute un signet par fichier dans le document final.",
          en: "Add one bookmark per file in the final document.",
        },
        default: "none",
        choices: [
          { value: "none", label: { fr: "Aucun", en: "None" } },
          { value: "file", label: { fr: "Un par fichier", en: "One per file" } },
        ],
      },
      {
        kind: "toggle",
        id: "flattenForms",
        label: { fr: "Aplatir les formulaires", en: "Flatten forms" },
        default: false,
      },
    ],
  },
  {
    id: "split",
    category: "organize",
    icon: "scissors",
    accent: "pdf",
    title: { fr: "Diviser PDF", en: "Split PDF" },
    blurb: {
      fr: "Séparez une page, une plage ou chaque page dans un fichier indépendant.",
      en: "Extract one page, a range, or every page into its own file.",
    },
    description: {
      fr: "Choisissez un découpage par plages, une page par fichier, ou des fichiers de taille maximale.",
      en: "Split by page ranges, one file per page, or cap each output file size.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "cards",
        id: "mode",
        label: { fr: "Mode de découpage", en: "Split mode" },
        default: "ranges",
        columns: 1,
        choices: [
          {
            value: "ranges",
            label: { fr: "Par plages de pages", en: "By page ranges" },
            desc: {
              fr: "Exemple : 1-3, 5, 8-10",
              en: "Example: 1-3, 5, 8-10",
            },
          },
          {
            value: "every",
            label: { fr: "Une page par fichier", en: "One file per page" },
            desc: { fr: "Utile pour envoyer ou imprimer séparément.", en: "Handy for sending or printing separately." },
          },
          {
            value: "chunks",
            label: { fr: "Par nombre de pages", en: "By page count" },
            desc: { fr: "Découpe en blocs de N pages.", en: "Splits into blocks of N pages." },
          },
        ],
      },
      {
        kind: "pages",
        id: "ranges",
        label: { fr: "Plages", en: "Ranges" },
        default: "1-",
        placeholder: "1-3, 5, 8-10",
        visibleIf: { id: "mode", in: ["ranges"] },
      },
      {
        kind: "number",
        id: "chunkSize",
        label: { fr: "Pages par fichier", en: "Pages per file" },
        default: 2,
        min: 1,
        max: 500,
        visibleIf: { id: "mode", in: ["chunks"] },
      },

    ],
  },
  {
    id: "organize",
    category: "organize",
    icon: "layout-grid",
    accent: "pdf",
    title: { fr: "Organiser PDF", en: "Organize PDF" },
    blurb: {
      fr: "Réordonnez, faites pivoter ou supprimez des pages d'un simple glisser-déposer.",
      en: "Reorder, rotate or delete pages with simple drag and drop.",
    },
    description: {
      fr: "Visualisez toutes les pages, déplacez-les, supprimez-les ou dupliquez-les avant d'enregistrer le nouveau document.",
      en: "See every page, move, delete or duplicate them before saving the new document.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    ui: "page-board",
    featured: true,
  },
  {
    id: "extract-pages",
    category: "organize",
    icon: "copy",
    accent: "pdf",
    title: { fr: "Extraire des pages", en: "Extract pages" },
    blurb: {
      fr: "Ne gardez que les pages qui vous intéressent dans un nouveau PDF.",
      en: "Keep only the pages you need in a new PDF.",
    },
    description: {
      fr: "Saisissez les pages à extraire, dans l'ordre souhaité : « 3, 1, 7-9 ».",
      en: "Enter the pages to extract, in the order you want: “3, 1, 7-9”.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "pages",
        id: "ranges",
        label: { fr: "Pages à extraire", en: "Pages to extract" },
        default: "1",
        placeholder: "3, 1, 7-9",
      },
      {
        kind: "toggle",
        id: "separate",
        label: { fr: "Un fichier par page", en: "One file per page" },
        default: false,
      },
    ],
  },
  {
    id: "rotate",
    category: "organize",
    icon: "rotate-cw",
    accent: "pdf",
    title: { fr: "Faire pivoter PDF", en: "Rotate PDF" },
    blurb: {
      fr: "Faites pivoter tout ou partie des pages, à 90°, 180° ou 270°.",
      en: "Rotate all or some pages by 90°, 180° or 270°.",
    },
    description: {
      fr: "Pivotez rapidement un scan à l'envers ou une page mal orientée.",
      en: "Quickly fix an upside-down scan or a sideways page.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "cards",
        id: "angle",
        label: { fr: "Rotation", en: "Rotation" },
        default: "90",
        columns: 2,
        choices: [
          { value: "90", label: { fr: "90° horaire", en: "90° clockwise" } },
          { value: "180", label: { fr: "180°", en: "180°" } },
          { value: "270", label: { fr: "90° antihoraire", en: "90° counter-clockwise" } },
          { value: "180-all", label: { fr: "Retourner toutes les pages", en: "Flip every page" } },
        ],
      },
      {
        kind: "pages",
        id: "ranges",
        label: { fr: "Pages concernées", en: "Pages" },
        default: "",
        placeholder: { fr: "Toutes les pages", en: "All pages" },
      },
    ],
  },
  {
    id: "crop",
    category: "organize",
    icon: "crop",
    accent: "pdf",
    title: { fr: "Rogner PDF", en: "Crop PDF" },
    blurb: {
      fr: "Réduisez les marges de vos documents ou recadrez une zone précise.",
      en: "Trim page margins or crop an exact area.",
    },
    description: {
      fr: "Définissez les marges à rogner en millimètres ou en pourcentage, page par page si besoin.",
      en: "Set the margins to trim in millimetres or percent, per page if needed.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    ui: "crop",
    options: [
      {
        kind: "range",
        id: "top",
        label: { fr: "Marge haute", en: "Top margin" },
        default: 0,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "mm",
      },
      {
        kind: "range",
        id: "right",
        label: { fr: "Marge droite", en: "Right margin" },
        default: 0,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "mm",
      },
      {
        kind: "range",
        id: "bottom",
        label: { fr: "Marge basse", en: "Bottom margin" },
        default: 0,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "mm",
      },
      {
        kind: "range",
        id: "left",
        label: { fr: "Marge gauche", en: "Left margin" },
        default: 0,
        min: 0,
        max: 40,
        step: 0.5,
        unit: "mm",
      },
      {
        kind: "toggle",
        id: "autoTrim",
        label: { fr: "Rogner les marges blanches automatiquement", en: "Auto-trim white margins" },
        hint: {
          fr: "Détecte les bords vides autour du contenu.",
          en: "Detects empty borders around the content.",
        },
        default: false,
      },
    ],
  },
  {
    id: "nup",
    category: "organize",
    icon: "grid-2x2",
    accent: "pdf",
    title: { fr: "Imposer (N-up)", en: "N-up layout" },
    blurb: {
      fr: "Placez plusieurs pages sur une seule feuille pour économiser du papier.",
      en: "Put several pages on a single sheet to save paper.",
    },
    description: {
      fr: "Composez 2, 4, 6 ou 9 pages par feuille, avec ou sans cadre de coupe.",
      en: "Lay out 2, 4, 6 or 9 pages per sheet, with optional cut borders.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "select",
        id: "perSheet",
        label: { fr: "Pages par feuille", en: "Pages per sheet" },
        default: "2",
        choices: [
          { value: "2", label: { fr: "2 pages", en: "2 pages" } },
          { value: "4", label: { fr: "4 pages", en: "4 pages" } },
          { value: "6", label: { fr: "6 pages", en: "6 pages" } },
          { value: "9", label: { fr: "9 pages", en: "9 pages" } },
        ],
      },
      {
        kind: "select",
        id: "pageSize",
        label: { fr: "Format de feuille", en: "Sheet size" },
        default: "a4",
        choices: [
          { value: "auto", label: { fr: "Automatique", en: "Automatic" } },
          { value: "a4", label: { fr: "A4", en: "A4" } },
          { value: "letter", label: { fr: "Letter", en: "Letter" } },
        ],
      },
      {
        kind: "toggle",
        id: "landscape",
        label: { fr: "Orientation paysage", en: "Landscape" },
        default: false,
      },
      {
        kind: "toggle",
        id: "borders",
        label: { fr: "Cadres de coupe", en: "Cut borders" },
        default: false,
      },
      {
        kind: "range",
        id: "gap",
        label: { fr: "Espacement", en: "Gap" },
        default: 4,
        min: 0,
        max: 30,
        unit: "pt",
      },
    ],
  },
  {
    id: "compare",
    category: "organize",
    icon: "git-compare",
    accent: "pdf",
    title: { fr: "Comparer PDF", en: "Compare PDF" },
    blurb: {
      fr: "Repérez les différences entre deux versions, page par page.",
      en: "Spot the differences between two versions, page by page.",
    },
    description: {
      fr: "Deux PDF, un rapport côte à côte avec les zones modifiées mises en évidence.",
      en: "Two PDFs, one side-by-side report with changed areas highlighted.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: true,
    maxFiles: 2,
    minFiles: 2,
    ui: "compare",
    badge: "new",
    options: [
      {
        kind: "select",
        id: "layout",
        label: { fr: "Disposition", en: "Layout" },
        default: "side",
        choices: [
          { value: "side", label: { fr: "Côte à côte", en: "Side by side" } },
          { value: "overlay", label: { fr: "Superposition", en: "Overlay" } },
        ],
      },
      {
        kind: "range",
        id: "dpi",
        label: { fr: "Précision", en: "Precision" },
        default: 110,
        min: 72,
        max: 200,
        step: 2,
        unit: "dpi",
      },
    ],
  },

  /* ───────────────────────── Optimize ───────────────────────── */
  {
    id: "compress",
    category: "optimize",
    icon: "minimize-2",
    accent: "pdf",
    title: { fr: "Compresser PDF", en: "Compress PDF" },
    blurb: {
      fr: "Réduisez le poids de vos PDF tout en gardant une qualité lisible.",
      en: "Shrink your PDFs while keeping them readable.",
    },
    description: {
      fr: "Choisissez un niveau de compression : nettoyage structurel, compression des flux et réencodage des images intégrées, sans rasteriser le texte.",
      en: "Pick a compression level: structural cleanup, stream compression and embedded-image re-encoding, without rasterising text.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "cards",
        id: "level",
        label: { fr: "Niveau", en: "Level" },
        default: "recommended",
        columns: 1,
        choices: [
          {
            value: "extreme",
            label: { fr: "Compression extrême", en: "Extreme compression" },
            desc: {
              fr: "Fichier le plus léger, qualité dégradée. Idéal pour le web.",
              en: "Smallest file, lower quality. Best for the web.",
            },
          },
          {
            value: "recommended",
            label: { fr: "Recommandé", en: "Recommended" },
            desc: {
              fr: "Bon équilibre entre netteté et poids du fichier.",
              en: "Good balance between sharpness and file size.",
            },
          },
          {
            value: "light",
            label: { fr: "Compression légère", en: "Light compression" },
            desc: {
              fr: "Texte net et images de bonne qualité.",
              en: "Crisp text and good-quality images.",
            },
          },
        ],
      },
      {
        kind: "select",
        id: "quality",
        label: { fr: "Qualité d'image", en: "Image quality" },
        default: "auto",
        choices: [
          { value: "auto", label: { fr: "Automatique", en: "Automatic" } },
          { value: "35", label: { fr: "Basse (35 %)", en: "Low (35%)" } },
          { value: "55", label: { fr: "Moyenne (55 %)", en: "Medium (55%)" } },
          { value: "75", label: { fr: "Bonne (75 %)", en: "Good (75%)" } },
          { value: "90", label: { fr: "Haute (90 %)", en: "High (90%)" } },
        ],
      },
      {
        kind: "toggle",
        id: "grayscale",
        label: { fr: "Convertir en niveaux de gris", en: "Convert to grayscale" },
        default: false,
      },
      {
        kind: "toggle",
        id: "stripMetadata",
        label: { fr: "Supprimer les métadonnées", en: "Remove metadata" },
        default: true,
      },
    ],
  },
  {
    id: "repair",
    category: "optimize",
    icon: "wrench",
    accent: "pdf",
    title: { fr: "Réparer PDF", en: "Repair PDF" },
    blurb: {
      fr: "Récupérez un PDF endommagé, tronqué ou illisible.",
      en: "Recover a damaged, truncated or unreadable PDF.",
    },
    description: {
      fr: "Dok-uments reconstruit la structure du fichier. Si les objets sont irrécupérables, les pages sont reconstruites à partir de leur rendu.",
      en: "Dok-uments rebuilds the file structure. If objects are unrecoverable, pages are rebuilt from their rendering.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "toggle",
        id: "rebuild",
        label: { fr: "Reconstruction complète (rendu image)", en: "Full rebuild (image rendering)" },
        hint: {
          fr: "Solution de dernier recours : le texte devient non sélectionnable.",
          en: "Last resort: text is no longer selectable.",
        },
        default: false,
      },
    ],
  },
  {
    id: "ocr",
    category: "optimize",
    icon: "scan-text",
    accent: "pdf",
    title: { fr: "OCR PDF", en: "OCR PDF" },
    blurb: {
      fr: "Rendez un PDF scanné indexable et copiable grâce à la reconnaissance de texte.",
      en: "Make a scanned PDF searchable and copyable with text recognition.",
    },
    description: {
      fr: "La couche texte est ajoutée par-dessus l'image d'origine. Choisissez les langues présentes dans le document.",
      en: "A text layer is added on top of the original image. Choose the languages present in the document.",
    },
    accept: ["pdf", "jpg", "jpeg", "png", "tif", "tiff", "bmp", "webp"],
    acceptLabel: {
      fr: "PDF ou images (JPG, PNG, TIFF, BMP, WEBP)",
      en: "PDF or images (JPG, PNG, TIFF, BMP, WEBP)",
    },
    multiple: false,
    minFiles: 1,
    requires: "tesseract",
    badge: "beta",
    options: [
      {
        kind: "select",
        id: "lang",
        label: { fr: "Langues", en: "Languages" },
        default: "fra+eng",
        choices: [
          { value: "fra+eng", label: { fr: "Français + anglais", en: "French + English" } },
          { value: "eng", label: { fr: "Anglais", en: "English" } },
          { value: "fra", label: { fr: "Français", en: "French" } },
          { value: "deu", label: { fr: "Allemand", en: "German" } },
          { value: "spa", label: { fr: "Espagnol", en: "Spanish" } },
          { value: "ita", label: { fr: "Italien", en: "Italian" } },
          { value: "por", label: { fr: "Portugais", en: "Portuguese" } },
          { value: "nld", label: { fr: "Néerlandais", en: "Dutch" } },
        ],
      },
      {
        kind: "select",
        id: "output",
        label: { fr: "Résultat", en: "Output" },
        default: "pdf",
        choices: [
          { value: "pdf", label: { fr: "PDF recherchable", en: "Searchable PDF" } },
          { value: "text", label: { fr: "Texte brut", en: "Plain text" } },
          { value: "both", label: { fr: "Les deux (ZIP)", en: "Both (ZIP)" } },
        ],
      },
    ],
  },

  /* ───────────────────────── Convert: PDF → ───────────────────────── */
  {
    id: "pdf-to-word",
    category: "convert",
    icon: "file-text",
    accent: "office",
    title: { fr: "PDF en Word", en: "PDF to Word" },
    blurb: {
      fr: "Obtenez un document DOCX modifiable, texte et images conservés.",
      en: "Get an editable DOCX with text and images preserved.",
    },
    description: {
      fr: "Le texte est réassemblé dans des paragraphes et les images sont replacées au plus près de leur position d'origine.",
      en: "Text is reassembled into paragraphs and images are placed close to their original position.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    featured: true,
    badge: "beta",
    options: [
      {
        kind: "toggle",
        id: "images",
        label: { fr: "Inclure les images", en: "Include images" },
        default: true,
      },

      {
        kind: "toggle",
        id: "pageBreaks",
        label: { fr: "Saut de page par page", en: "Page break per page" },
        default: true,
      },
    ],
  },
  {
    id: "pdf-to-excel",
    category: "convert",
    icon: "file-spreadsheet",
    accent: "office",
    title: { fr: "PDF en Excel", en: "PDF to Excel" },
    blurb: {
      fr: "Transférez les données de vos PDF vers des feuilles de calcul XLSX.",
      en: "Move data from your PDFs into XLSX spreadsheets.",
    },
    description: {
      fr: "Les colonnes sont détectées d'après l'alignement des éléments, page par page, dans un classeur Excel.",
      en: "Columns are detected from element alignment, page by page, in an Excel workbook.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    featured: true,
    badge: "beta",
    options: [
      {
        kind: "toggle",
        id: "sheetPerPage",
        label: { fr: "Une feuille par page", en: "One sheet per page" },
        default: true,
      },
      {
        kind: "toggle",
        id: "headers",
        label: { fr: "Mettre en forme les en-têtes", en: "Style header rows" },
        default: true,
      },
    ],
  },
  {
    id: "pdf-to-pptx",
    category: "convert",
    icon: "presentation",
    accent: "office",
    title: { fr: "PDF en PowerPoint", en: "PDF to PowerPoint" },
    blurb: {
      fr: "Transformez chaque page en diapositive PPTX fidèle à l'original.",
      en: "Turn every page into a PPTX slide faithful to the original.",
    },
    description: {
      fr: "Chaque page est rendue en haute définition et placée plein cadre dans une diapositive au bon format.",
      en: "Each page is rendered in high definition and placed full-bleed on a correctly sized slide.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    badge: "beta",
    options: [
      {
        kind: "select",
        id: "quality",
        label: { fr: "Qualité", en: "Quality" },
        default: "high",
        choices: [
          { value: "standard", label: { fr: "Standard (150 dpi)", en: "Standard (150 dpi)" } },
          { value: "high", label: { fr: "Haute (200 dpi)", en: "High (200 dpi)" } },
          { value: "max", label: { fr: "Maximale (300 dpi)", en: "Maximum (300 dpi)" } },
        ],
      },
    ],
  },
  {
    id: "pdf-to-jpg",
    category: "convert",
    icon: "image-down",
    accent: "image",
    title: { fr: "PDF en JPG", en: "PDF to JPG" },
    blurb: {
      fr: "Extrayez chaque page en image JPG, prête pour le web ou le print.",
      en: "Extract every page as a JPG image, ready for web or print.",
    },
    description: {
      fr: "Choisissez la résolution et la qualité, puis récupérez toutes les images dans une archive ZIP.",
      en: "Choose resolution and quality, then download every image in a ZIP archive.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "range",
        id: "dpi",
        label: { fr: "Résolution", en: "Resolution" },
        default: 150,
        min: 72,
        max: 400,
        step: 2,
        unit: "dpi",
      },
      {
        kind: "range",
        id: "quality",
        label: { fr: "Qualité JPEG", en: "JPEG quality" },
        default: 90,
        min: 30,
        max: 100,
        unit: "%",
      },
      {
        kind: "pages",
        id: "ranges",
        label: { fr: "Pages", en: "Pages" },
        default: "",
        placeholder: "",
      },
    ],
  },
  {
    id: "pdf-to-png",
    category: "convert",
    icon: "image",
    accent: "image",
    title: { fr: "PDF en PNG", en: "PDF to PNG" },
    blurb: {
      fr: "Convertissez vos pages en PNG transparents et sans perte.",
      en: "Convert your pages into lossless, transparent PNGs.",
    },
    description: {
      fr: "Idéal pour les schémas, les captures et les pages qui contiennent du texte fin.",
      en: "Ideal for diagrams, screenshots and pages with fine text.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "range",
        id: "dpi",
        label: { fr: "Résolution", en: "Resolution" },
        default: 150,
        min: 72,
        max: 400,
        step: 2,
        unit: "dpi",
      },
      {
        kind: "toggle",
        id: "transparent",
        label: { fr: "Fond transparent", en: "Transparent background" },
        default: false,
      },
      {
        kind: "pages",
        id: "ranges",
        label: { fr: "Pages", en: "Pages" },
        default: "",
        placeholder: "",
      },
    ],
  },
  {
    id: "pdf-to-markdown",
    category: "convert",
    icon: "file-code",
    accent: "office",
    title: { fr: "PDF en Markdown", en: "PDF to Markdown" },
    blurb: {
      fr: "Convertissez vos notes et documents en Markdown propre.",
      en: "Turn your notes and documents into clean Markdown.",
    },
    description: {
      fr: "Titres, paragraphes et listes sont détectés d'après les tailles de police et les puces.",
      en: "Headings, paragraphs and lists are detected from font sizes and bullets.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    badge: "new",
    options: [
      {
        kind: "toggle",
        id: "pageMarkers",
        label: { fr: "Ajouter des séparateurs de page", en: "Add page separators" },
        default: false,
      },
    ],
  },
  {
    id: "pdf-to-html",
    category: "convert",
    icon: "code-2",
    accent: "office",
    title: { fr: "PDF en HTML", en: "PDF to HTML" },
    blurb: {
      fr: "Obtenez une page web fidèle, texte sélectionnable et images intégrées.",
      en: "Get a faithful web page with selectable text and embedded images.",
    },
    description: {
      fr: "Le rendu conserve la mise en page d'origine. Les images sont incluses dans l'archive.",
      en: "The output keeps the original layout. Images are included in the archive.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "toggle",
        id: "singleFile",
        label: { fr: "Fichier HTML unique", en: "Single HTML file" },
        hint: {
          fr: "Images encodées en base64, aucun dossier annexe.",
          en: "Base64-encoded images, no side folder.",
        },
        default: true,
      },
    ],
  },
  {
    id: "pdf-to-text",
    category: "convert",
    icon: "file-type",
    accent: "office",
    title: { fr: "PDF en texte", en: "PDF to text" },
    blurb: {
      fr: "Extrayez tout le texte brut d'un PDF, sans mise en forme.",
      en: "Extract all the raw text from a PDF, without formatting.",
    },
    description: {
      fr: "Parfait pour alimenter un script, un tableur ou une base de connaissances.",
      en: "Perfect for feeding a script, a spreadsheet or a knowledge base.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "select",
        id: "layout",
        label: { fr: "Disposition", en: "Layout" },
        default: "preserve",
        choices: [
          { value: "preserve", label: { fr: "Conserver les colonnes", en: "Preserve columns" } },
          { value: "raw", label: { fr: "Texte brut", en: "Raw text" } },
        ],
      },
    ],
  },

  /* ───────────────────────── Convert: → PDF ───────────────────────── */
  {
    id: "word-to-pdf",
    category: "convert",
    icon: "file-text",
    accent: "office",
    title: { fr: "Word en PDF", en: "Word to PDF" },
    blurb: {
      fr: "Convertissez vos documents DOCX en PDF prêt à partager.",
      en: "Convert your DOCX documents into share-ready PDFs.",
    },
    description: {
      fr: "La mise en forme, les styles et les images du document sont conservés puis imprimés en PDF.",
      en: "The document's formatting, styles and images are preserved and printed to PDF.",
    },
    accept: ["docx", "doc", "rtf", "odt", "txt", "md", "markdown", "html", "htm"],
    acceptLabel: {
      fr: "Documents Word, OpenDocument, texte ou HTML",
      en: "Word, OpenDocument, text or HTML documents",
    },
    multiple: true,
    minFiles: 1,
    requires: "chrome",
    featured: true,
    options: [
      {
        kind: "select",
        id: "pageSize",
        label: { fr: "Format", en: "Page size" },
        default: "a4",
        choices: [
          { value: "a4", label: { fr: "A4", en: "A4" } },
          { value: "letter", label: { fr: "Letter", en: "Letter" } },
          { value: "a5", label: { fr: "A5", en: "A5" } },
        ],
      },
      {
        kind: "select",
        id: "orientation",
        label: { fr: "Orientation", en: "Orientation" },
        default: "portrait",
        choices: [
          { value: "portrait", label: { fr: "Portrait", en: "Portrait" } },
          { value: "landscape", label: { fr: "Paysage", en: "Landscape" } },
        ],
      },
      {
        kind: "range",
        id: "margin",
        label: { fr: "Marges", en: "Margins" },
        default: 18,
        min: 0,
        max: 40,
        unit: "mm",
      },

    ],
  },
  {
    id: "excel-to-pdf",
    category: "convert",
    icon: "file-spreadsheet",
    accent: "office",
    title: { fr: "Excel en PDF", en: "Excel to PDF" },
    blurb: {
      fr: "Imprimez vos classeurs XLSX ou CSV en PDF propres et lisibles.",
      en: "Print your XLSX or CSV workbooks as clean, readable PDFs.",
    },
    description: {
      fr: "Chaque feuille devient un tableau mis en page, avec en-têtes répétés et ajustement à la largeur.",
      en: "Each sheet becomes a laid-out table, with repeated headers and fit-to-width scaling.",
    },
    accept: ["xlsx", "xlsm", "csv", "tsv"],
    acceptLabel: { fr: "Classeurs Excel ou CSV", en: "Excel workbooks or CSV" },
    multiple: true,
    minFiles: 1,
    requires: "chrome",
    options: [
      {
        kind: "select",
        id: "orientation",
        label: { fr: "Orientation", en: "Orientation" },
        default: "landscape",
        choices: [
          { value: "landscape", label: { fr: "Paysage", en: "Landscape" } },
          { value: "portrait", label: { fr: "Portrait", en: "Portrait" } },
        ],
      },
      {
        kind: "toggle",
        id: "grid",
        label: { fr: "Afficher la grille", en: "Show grid" },
        default: true,
      },
      {
        kind: "toggle",
        id: "allSheets",
        label: { fr: "Toutes les feuilles", en: "All sheets" },
        default: true,
      },
    ],
  },
  {
    id: "ppt-to-pdf",
    category: "convert",
    icon: "presentation",
    accent: "office",
    title: { fr: "PowerPoint en PDF", en: "PowerPoint to PDF" },
    blurb: {
      fr: "Transformez vos présentations PPTX en PDF fidèles.",
      en: "Turn your PPTX presentations into faithful PDFs.",
    },
    description: {
      fr: "Textes, couleurs et images des diapositives sont recomposés puis imprimés en PDF.",
      en: "Slide text, colours and images are recomposed and printed to PDF.",
    },
    accept: ["pptx"],
    acceptLabel: { fr: "Présentations PowerPoint (.pptx)", en: "PowerPoint presentations (.pptx)" },
    multiple: true,
    minFiles: 1,
    requires: "chrome",
    badge: "beta",
    options: [
      {
        kind: "select",
        id: "orientation",
        label: { fr: "Orientation", en: "Orientation" },
        default: "landscape",
        choices: [
          { value: "landscape", label: { fr: "Paysage (16:9)", en: "Landscape (16:9)" } },
          { value: "portrait", label: { fr: "Portrait", en: "Portrait" } },
        ],
      },

    ],
  },
  {
    id: "html-to-pdf",
    category: "convert",
    icon: "globe",
    accent: "office",
    title: { fr: "HTML en PDF", en: "HTML to PDF" },
    blurb: {
      fr: "Convertissez une page web ou du code HTML en PDF.",
      en: "Convert a web page or raw HTML into a PDF.",
    },
    description: {
      fr: "Collez une URL ou du HTML, ou déposez un fichier .html : la page est chargée, rendue puis imprimée en PDF.",
      en: "Paste a URL or raw HTML, or drop an .html file: the page is loaded, rendered and printed to PDF.",
    },
    accept: ["html", "htm", "txt"],
    acceptLabel: { fr: "Fichier HTML (ou collez une URL / du code)", en: "HTML file (or paste a URL / code)" },
    multiple: false,
    minFiles: 0,
    requires: "chrome",
    options: [
      {
        kind: "select",
        id: "source",
        label: { fr: "Source", en: "Source" },
        default: "url",
        choices: [
          { value: "url", label: { fr: "Adresse web", en: "Web address" } },
          { value: "html", label: { fr: "Code HTML", en: "HTML code" } },
        ],
      },
      {
        kind: "text",
        id: "url",
        label: { fr: "URL de la page", en: "Page URL" },
        default: "",
        placeholder: "https://exemple.com",
        visibleIf: { id: "source", in: ["url"] },
      },
      {
        kind: "text",
        id: "html",
        label: { fr: "Code HTML", en: "HTML code" },
        default: "",
        multiline: true,
        visibleIf: { id: "source", in: ["html"] },
      },
      {
        kind: "select",
        id: "pageSize",
        label: { fr: "Format", en: "Page size" },
        default: "a4",
        choices: [
          { value: "a4", label: { fr: "A4", en: "A4" } },
          { value: "letter", label: { fr: "Letter", en: "Letter" } },
          { value: "a3", label: { fr: "A3", en: "A3" } },
        ],
      },
      {
        kind: "select",
        id: "orientation",
        label: { fr: "Orientation", en: "Orientation" },
        default: "portrait",
        choices: [
          { value: "portrait", label: { fr: "Portrait", en: "Portrait" } },
          { value: "landscape", label: { fr: "Paysage", en: "Landscape" } },
        ],
      },
      {
        kind: "toggle",
        id: "background",
        label: { fr: "Imprimer les arrière-plans", en: "Print backgrounds" },
        default: true,
      },
    ],
  },
  {
    id: "markdown-to-pdf",
    category: "convert",
    icon: "file-code",
    accent: "office",
    title: { fr: "Markdown en PDF", en: "Markdown to PDF" },
    blurb: {
      fr: "Mettez en page vos fichiers Markdown dans un PDF soigné.",
      en: "Lay out your Markdown files in a polished PDF.",
    },
    description: {
      fr: "Titres, tableaux, blocs de code et citations sont rendus avec une typographie de document.",
      en: "Headings, tables, code blocks and quotes are rendered with document typography.",
    },
    accept: ["md", "markdown", "txt"],
    acceptLabel: { fr: "Fichiers Markdown", en: "Markdown files" },
    multiple: false,
    minFiles: 1,
    requires: "chrome",
    options: [
      {
        kind: "select",
        id: "pageSize",
        label: { fr: "Format", en: "Page size" },
        default: "a4",
        choices: [
          { value: "a4", label: { fr: "A4", en: "A4" } },
          { value: "letter", label: { fr: "Letter", en: "Letter" } },
        ],
      },
      {
        kind: "toggle",
        id: "toc",
        label: { fr: "Table des matières", en: "Table of contents" },
        default: true,
      },
    ],
  },
  {
    id: "image-to-pdf",
    category: "convert",
    icon: "file-image",
    accent: "image",
    title: { fr: "Image en PDF", en: "Image to PDF" },
    blurb: {
      fr: "Assemblez vos images en un PDF unique, aux bonnes dimensions.",
      en: "Assemble your images into a single, correctly sized PDF.",
    },
    description: {
      fr: "Chaque image devient une page. Choisissez le format, l'orientation et le cadrage de vos images.",
      en: "Each image becomes a page. Choose the format, orientation and image fitting.",
    },
    accept: IMAGE_EXTENSIONS,
    acceptLabel: imagesAcceptLabel,
    multiple: true,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "select",
        id: "pageSize",
        label: { fr: "Format des pages", en: "Page size" },
        default: "fit",
        choices: [
          { value: "fit", label: { fr: "Au format de l'image", en: "Same as image" } },
          { value: "a4", label: { fr: "A4", en: "A4" } },
          { value: "letter", label: { fr: "Letter", en: "Letter" } },
        ],
      },
      {
        kind: "select",
        id: "orientation",
        label: { fr: "Orientation", en: "Orientation" },
        default: "auto",
        choices: [
          { value: "auto", label: { fr: "Automatique", en: "Automatic" } },
          { value: "portrait", label: { fr: "Portrait", en: "Portrait" } },
          { value: "landscape", label: { fr: "Paysage", en: "Landscape" } },
        ],
        visibleIf: { id: "pageSize", in: ["a4", "letter"] },
      },
      {
        kind: "select",
        id: "fit",
        label: { fr: "Cadrage", en: "Fitting" },
        default: "contain",
        choices: [
          { value: "contain", label: { fr: "Contenir (marges)", en: "Contain (margins)" } },
          { value: "cover", label: { fr: "Couvrir (rognage)", en: "Cover (crop)" } },
          { value: "stretch", label: { fr: "Étirer", en: "Stretch" } },
        ],
        visibleIf: { id: "pageSize", in: ["a4", "letter"] },
      },
      {
        kind: "range",
        id: "margin",
        label: { fr: "Marges", en: "Margins" },
        default: 0,
        min: 0,
        max: 40,
        unit: "mm",
        visibleIf: { id: "pageSize", in: ["a4", "letter"] },
      },

      {
        kind: "toggle",
        id: "separate",
        label: { fr: "Un PDF par image", en: "One PDF per image" },
        default: false,
      },
    ],
  },

  /* ───────────────────────── Edit ───────────────────────── */
  {
    id: "edit-pdf",
    category: "edit",
    icon: "pen-tool",
    accent: "pdf",
    title: { fr: "Modifier PDF", en: "Edit PDF" },
    blurb: {
      fr: "Ajoutez du texte, des images, des formes ou masquez un passage.",
      en: "Add text, images, shapes, or mask a passage.",
    },
    description: {
      fr: "Un éditeur simple : cliquez sur la page pour ajouter du texte, une image, un rectangle, un surlignage ou un masque blanc.",
      en: "A simple editor: click the page to add text, an image, a rectangle, a highlight or a white mask.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    ui: "editor",
    featured: true,
    badge: "new",
  },
  {
    id: "sign",
    category: "edit",
    icon: "signature",
    accent: "pdf",
    title: { fr: "Signer PDF", en: "Sign PDF" },
    blurb: {
      fr: "Dessinez, importez ou tapez votre signature et apposez-la sur le document.",
      en: "Draw, upload or type your signature and place it on the document.",
    },
    description: {
      fr: "Signature manuscrite au doigt ou à la souris, image importée ou signature tapée : positionnez-la où vous voulez.",
      en: "Hand-drawn signature with mouse or finger, imported image or typed signature: place it wherever you like.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    ui: "signature",
    featured: true,
  },
  {
    id: "watermark",
    category: "edit",
    icon: "stamp",
    accent: "pdf",
    title: { fr: "Filigrane", en: "Watermark" },
    blurb: {
      fr: "Apposez un texte ou une image en filigrane sur vos pages.",
      en: "Stamp text or an image watermark across your pages.",
    },
    description: {
      fr: "Texte, image, couleur, opacité, rotation et répétition : tout est réglable.",
      en: "Text, image, colour, opacity, rotation and tiling: everything is adjustable.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "cards",
        id: "mode",
        label: { fr: "Type de filigrane", en: "Watermark type" },
        default: "text",
        columns: 2,
        choices: [
          { value: "text", label: { fr: "Texte", en: "Text" } },
          { value: "image", label: { fr: "Image", en: "Image" } },
        ],
      },
      {
        kind: "text",
        id: "text",
        label: { fr: "Texte du filigrane", en: "Watermark text" },
        default: "CONFIDENTIEL",
        maxLength: 120,
        visibleIf: { id: "mode", in: ["text"] },
      },
      {
        kind: "file",
        id: "image",
        label: { fr: "Image du filigrane", en: "Watermark image" },
        default: "",
        accept: "image/png,image/jpeg,image/webp,image/svg+xml",
        purpose: "watermark",
        visibleIf: { id: "mode", in: ["image"] },
      },
      {
        kind: "range",
        id: "opacity",
        label: { fr: "Opacité", en: "Opacity" },
        default: 25,
        min: 5,
        max: 100,
        unit: "%",
      },
      {
        kind: "number",
        id: "size",
        label: { fr: "Taille", en: "Size" },
        default: 48,
        min: 8,
        max: 200,
        unit: "pt",
      },
      {
        kind: "color",
        id: "color",
        label: { fr: "Couleur", en: "Colour" },
        default: "#e0342b",
        visibleIf: { id: "mode", in: ["text"] },
      },
      {
        kind: "range",
        id: "rotation",
        label: { fr: "Rotation", en: "Rotation" },
        default: 45,
        min: -90,
        max: 90,
        step: 5,
        unit: "°",
      },
      {
        kind: "select",
        id: "layout",
        label: { fr: "Disposition", en: "Layout" },
        default: "center",
        choices: [
          { value: "center", label: { fr: "Au centre", en: "Centred" } },
          { value: "tile", label: { fr: "Répété en mosaïque", en: "Tiled" } },
          { value: "corner", label: { fr: "Coin inférieur droit", en: "Bottom right corner" } },
        ],
      },
      {
        kind: "pages",
        id: "ranges",
        label: { fr: "Pages", en: "Pages" },
        default: "",
        placeholder: "",
      },
    ],
  },
  {
    id: "page-numbers",
    category: "edit",
    icon: "hash",
    accent: "pdf",
    title: { fr: "Numéros de pages", en: "Page numbers" },
    blurb: {
      fr: "Insérez des numéros de pages où vous voulez, au format de votre choix.",
      en: "Insert page numbers where you want, in the format you like.",
    },
    description: {
      fr: "Position, premier numéro, police, taille, couleur et motif (« Page 3 / 12 »).",
      en: "Position, first number, font, size, colour and pattern (“Page 3 / 12”).",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "select",
        id: "position",
        label: { fr: "Position", en: "Position" },
        default: "bottom-center",
        choices: [
          { value: "bottom-left", label: { fr: "Bas gauche", en: "Bottom left" } },
          { value: "bottom-center", label: { fr: "Bas centre", en: "Bottom centre" } },
          { value: "bottom-right", label: { fr: "Bas droite", en: "Bottom right" } },
          { value: "top-left", label: { fr: "Haut gauche", en: "Top left" } },
          { value: "top-center", label: { fr: "Haut centre", en: "Top centre" } },
          { value: "top-right", label: { fr: "Haut droite", en: "Top right" } },
        ],
      },
      {
        kind: "text",
        id: "pattern",
        label: { fr: "Format", en: "Format" },
        hint: {
          fr: "{%p} = page, {%n} = total. Ex. : « Page {%p} / {%n} »",
          en: "{%p} = page, {%n} = total. E.g. “Page {%p} / {%n}”",
        },
        default: "{%p} / {%n}",
      },
      {
        kind: "number",
        id: "startAt",
        label: { fr: "Commencer à", en: "Start at" },
        default: 1,
        min: 0,
        max: 10000,
      },
      {
        kind: "range",
        id: "size",
        label: { fr: "Taille", en: "Size" },
        default: 10,
        min: 6,
        max: 36,
        unit: "pt",
      },
      {
        kind: "color",
        id: "color",
        label: { fr: "Couleur", en: "Colour" },
        default: "#333333",
      },
      {
        kind: "select",
        id: "font",
        label: { fr: "Police", en: "Font" },
        default: "helvetica",
        choices: [
          { value: "helvetica", label: { fr: "Helvetica", en: "Helvetica" } },
          { value: "times", label: { fr: "Times", en: "Times" } },
          { value: "courier", label: { fr: "Courier", en: "Courier" } },
        ],
      },
      {
        kind: "select",
        id: "margin",
        label: { fr: "Distance du bord", en: "Edge distance" },
        default: "24",
        choices: [
          { value: "12", label: { fr: "Très près", en: "Very close" } },
          { value: "24", label: { fr: "Normal", en: "Normal" } },
          { value: "48", label: { fr: "Loin du bord", en: "Far from edge" } },
        ],
      },
    ],
  },
  {
    id: "redact",
    category: "edit",
    icon: "eye-off",
    accent: "security",
    title: { fr: "Censurer PDF", en: "Redact PDF" },
    blurb: {
      fr: "Masquez définitivement des informations sensibles dans vos PDF.",
      en: "Permanently hide sensitive information in your PDFs.",
    },
    description: {
      fr: "Dessinez des zones noires : la page est aplatie, le texte en dessous est réellement supprimé.",
      en: "Draw black boxes: the page is flattened and the underlying text is genuinely removed.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    ui: "editor",
    options: [
      {
        kind: "select",
        id: "color",
        label: { fr: "Couleur des zones", en: "Box colour" },
        default: "#101014",
        choices: [
          { value: "#101014", label: { fr: "Noir", en: "Black" } },
          { value: "#ffffff", label: { fr: "Blanc", en: "White" } },
        ],
      },
      {
        kind: "range",
        id: "dpi",
        label: { fr: "Résolution de reconstruction", en: "Rebuild resolution" },
        default: 200,
        min: 100,
        max: 400,
        step: 10,
        unit: "dpi",
      },
    ],
  },

  /* ───────────────────────── Security ───────────────────────── */
  {
    id: "protect",
    category: "security",
    icon: "lock",
    accent: "security",
    title: { fr: "Protéger PDF", en: "Protect PDF" },
    blurb: {
      fr: "Chiffrez vos PDF avec un mot de passe et des permissions.",
      en: "Encrypt your PDFs with a password and permissions.",
    },
    description: {
      fr: "Chiffrement AES-256. Choisissez ce que le lecteur pourra faire : imprimer, copier, modifier.",
      en: "AES-256 encryption. Choose what the reader may do: print, copy, modify.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "password",
        id: "userPassword",
        label: { fr: "Mot de passe d'ouverture", en: "Open password" },
        hint: {
          fr: "Demandé à l'ouverture du document.",
          en: "Asked when opening the document.",
        },
        default: "",
        placeholder: "Requis",
      },
      {
        kind: "password",
        id: "ownerPassword",
        label: { fr: "Mot de passe propriétaire", en: "Owner password" },
        hint: {
          fr: "Optionnel. Contrôle les permissions (défaut : aléatoire).",
          en: "Optional. Controls permissions (random by default).",
        },
        default: "",
      },
      {
        kind: "select",
        id: "permissions",
        label: { fr: "Permissions", en: "Permissions" },
        default: "print",
        choices: [
          { value: "all", label: { fr: "Tout autoriser", en: "Allow everything" } },
          { value: "print", label: { fr: "Imprimer uniquement", en: "Print only" } },
          { value: "view", label: { fr: "Lecture seule", en: "Read only" } },
        ],
      },
    ],
  },
  {
    id: "unlock",
    category: "security",
    icon: "lock-open",
    accent: "security",
    title: { fr: "Déverrouiller PDF", en: "Unlock PDF" },
    blurb: {
      fr: "Retirez le mot de passe d'un PDF que vous possédez.",
      en: "Remove the password from a PDF you own.",
    },
    description: {
      fr: "Indiquez le mot de passe actuel : le fichier est réenregistré sans chiffrement.",
      en: "Enter the current password: the file is re-saved without encryption.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    badge: "new",
    options: [
      {
        kind: "password",
        id: "password",
        label: { fr: "Mot de passe actuel", en: "Current password" },
        default: "",
        placeholder: { fr: "Laisser vide si aucun", en: "Leave blank if none" },
      },
    ],
  },

  /* ───────────────────────── Images ───────────────────────── */
  {
    id: "image-convert",
    category: "image",
    icon: "refresh-cw",
    accent: "image",
    title: { fr: "Convertir une image", en: "Convert image" },
    blurb: {
      fr: "PNG, JPG, JPEG, ICO, WEBP, AVIF, TIFF, GIF, BMP, PDF : tout dans tous les sens.",
      en: "PNG, JPG, JPEG, ICO, WEBP, AVIF, TIFF, GIF, BMP, PDF: every direction.",
    },
    description: {
      fr: "Convertissez un lot d'images vers le format de votre choix, avec redimensionnement, qualité et transparence maîtrisés.",
      en: "Convert a batch of images to any format, with controlled resizing, quality and transparency.",
    },
    accept: [...IMAGE_EXTENSIONS, "pdf"],
    acceptLabel: imagesAcceptLabel,
    multiple: true,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "select",
        id: "format",
        label: { fr: "Format de sortie", en: "Output format" },
        default: "jpg",
        choices: IMAGE_FORMAT_CHOICES,
      },
      {
        kind: "range",
        id: "quality",
        label: { fr: "Qualité", en: "Quality" },
        default: 90,
        min: 30,
        max: 100,
        unit: "%",
        visibleIf: { id: "format", in: ["jpg", "webp", "avif", "heic", "pdf"] },
      },
      {
        kind: "color",
        id: "background",
        label: { fr: "Fond (transparence aplatie)", en: "Background (flattened transparency)" },
        default: "#ffffff",
        visibleIf: { id: "format", in: ["jpg", "bmp", "pdf"] },
      },
      {
        kind: "select",
        id: "icoSizes",
        label: { fr: "Tailles de l'icône", en: "Icon sizes" },
        default: "16,32,48,256",
        choices: [
          { value: "16,32,48,256", label: { fr: "16, 32, 48, 256 px", en: "16, 32, 48, 256 px" } },
          { value: "16,24,32,48,64", label: { fr: "16 → 64 px", en: "16 → 64 px" } },
          { value: "32,64,128,256", label: { fr: "32 → 256 px", en: "32 → 256 px" } },
          { value: "256", label: { fr: "256 px seulement", en: "256 px only" } },
        ],
        visibleIf: { id: "format", in: ["ico"] },
      },
      {
        kind: "toggle",
        id: "resize",
        label: { fr: "Redimensionner", en: "Resize" },
        default: false,
      },
      {
        kind: "number",
        id: "width",
        label: { fr: "Largeur max.", en: "Max width" },
        default: 1920,
        min: 1,
        max: 12000,
        unit: "px",
        visibleIf: { id: "resize", in: [true] },
      },
      {
        kind: "toggle",
        id: "stripMetadata",
        label: { fr: "Supprimer les métadonnées (EXIF, GPS)", en: "Strip metadata (EXIF, GPS)" },
        default: true,
      },

    ],
  },
  {
    id: "image-compress",
    category: "image",
    icon: "archive",
    accent: "image",
    title: { fr: "Compresser une image", en: "Compress image" },
    blurb: {
      fr: "Allégez vos images sans voir la différence, ou visez un poids précis.",
      en: "Lighten your images with no visible difference, or hit an exact size.",
    },
    description: {
      fr: "Réglage par qualité ou par poids cible : Dok-uments cherche automatiquement le meilleur compromis.",
      en: "Adjust by quality or target size: Dok-uments automatically finds the best trade-off.",
    },
    accept: IMAGE_EXTENSIONS,
    acceptLabel: imagesAcceptLabel,
    multiple: true,
    minFiles: 1,
    featured: true,
    options: [
      {
        kind: "cards",
        id: "mode",
        label: { fr: "Objectif", en: "Goal" },
        default: "quality",
        columns: 2,
        choices: [
          { value: "quality", label: { fr: "Par qualité", en: "By quality" } },
          { value: "target", label: { fr: "Par poids cible", en: "By target size" } },
        ],
      },
      {
        kind: "range",
        id: "quality",
        label: { fr: "Qualité", en: "Quality" },
        default: 75,
        min: 20,
        max: 100,
        unit: "%",
        visibleIf: { id: "mode", in: ["quality"] },
      },
      {
        kind: "number",
        id: "targetKb",
        label: { fr: "Poids cible", en: "Target size" },
        default: 200,
        min: 10,
        max: 20000,
        unit: "Ko",
        visibleIf: { id: "mode", in: ["target"] },
      },
      {
        kind: "number",
        id: "maxWidth",
        label: { fr: "Largeur max.", en: "Max width" },
        hint: { fr: "0 = garder la taille d'origine.", en: "0 = keep original size." },
        default: 0,
        min: 0,
        max: 12000,
        unit: "px",
      },
      {
        kind: "toggle",
        id: "keepFormat",
        label: { fr: "Conserver le format d'origine", en: "Keep original format" },
        default: true,
      },
    ],
  },
  {
    id: "image-resize",
    category: "image",
    icon: "maximize-2",
    accent: "image",
    title: { fr: "Redimensionner une image", en: "Resize image" },
    blurb: {
      fr: "Ajustez largeur, hauteur ou pourcentage, sans perdre la proportion.",
      en: "Adjust width, height or percentage without losing proportions.",
    },
    description: {
      fr: "Redimensionnement par dimensions exactes ou par pourcentage, avec conservation du ratio.",
      en: "Resize by exact dimensions or by percentage, preserving the aspect ratio.",
    },
    accept: IMAGE_EXTENSIONS,
    acceptLabel: imagesAcceptLabel,
    multiple: true,
    minFiles: 1,
    options: [
      {
        kind: "select",
        id: "unit",
        label: { fr: "Mode", en: "Mode" },
        default: "pixels",
        choices: [
          { value: "pixels", label: { fr: "Pixels", en: "Pixels" } },
          { value: "percent", label: { fr: "Pourcentage", en: "Percentage" } },
        ],
      },
      {
        kind: "number",
        id: "width",
        label: { fr: "Largeur", en: "Width" },
        default: 1280,
        min: 1,
        max: 20000,
        unit: "px",
        visibleIf: { id: "unit", in: ["pixels"] },
      },
      {
        kind: "number",
        id: "height",
        label: { fr: "Hauteur (0 = auto)", en: "Height (0 = auto)" },
        default: 0,
        min: 0,
        max: 20000,
        unit: "px",
        visibleIf: { id: "unit", in: ["pixels"] },
      },
      {
        kind: "range",
        id: "percent",
        label: { fr: "Échelle", en: "Scale" },
        default: 50,
        min: 5,
        max: 300,
        unit: "%",
        visibleIf: { id: "unit", in: ["percent"] },
      },
      {
        kind: "select",
        id: "fit",
        label: { fr: "Ajustement", en: "Fit" },
        default: "inside",
        choices: [
          { value: "inside", label: { fr: "Contenir", en: "Inside" } },
          { value: "cover", label: { fr: "Remplir et rogner", en: "Cover and crop" } },
          { value: "fill", label: { fr: "Étirer", en: "Stretch" } },
        ],
        visibleIf: { id: "unit", in: ["pixels"] },
      },
      {
        kind: "color",
        id: "background",
        label: { fr: "Fond", en: "Background" },
        default: "#ffffff",
      },
    ],
  },
  {
    id: "image-crop",
    category: "image",
    icon: "crop",
    accent: "image",
    title: { fr: "Recadrer une image", en: "Crop image" },
    blurb: {
      fr: "Recadrez au ratio de votre choix, centré sur le sujet.",
      en: "Crop to any ratio, centred on the subject.",
    },
    description: {
      fr: "Ratios prédéfinis pour les réseaux sociaux, le web et l'impression.",
      en: "Preset ratios for social media, web and print.",
    },
    accept: IMAGE_EXTENSIONS,
    acceptLabel: imagesAcceptLabel,
    multiple: true,
    minFiles: 1,
    options: [
      {
        kind: "select",
        id: "ratio",
        label: { fr: "Ratio", en: "Aspect ratio" },
        default: "1:1",
        choices: [
          { value: "free", label: { fr: "Marges personnalisées", en: "Custom margins" } },
          { value: "1:1", label: { fr: "Carré 1:1", en: "Square 1:1" } },
          { value: "4:3", label: { fr: "4:3", en: "4:3" } },
          { value: "3:2", label: { fr: "3:2", en: "3:2" } },
          { value: "16:9", label: { fr: "16:9", en: "16:9" } },
          { value: "9:16", label: { fr: "9:16 (story)", en: "9:16 (story)" } },
          { value: "2:3", label: { fr: "2:3 (portrait)", en: "2:3 (portrait)" } },
        ],
      },
      {
        kind: "range",
        id: "top",
        label: { fr: "Haut", en: "Top" },
        default: 0,
        min: 0,
        max: 49,
        unit: "%",
        visibleIf: { id: "ratio", in: ["free"] },
      },
      {
        kind: "range",
        id: "bottom",
        label: { fr: "Bas", en: "Bottom" },
        default: 0,
        min: 0,
        max: 49,
        unit: "%",
        visibleIf: { id: "ratio", in: ["free"] },
      },
      {
        kind: "range",
        id: "left",
        label: { fr: "Gauche", en: "Left" },
        default: 0,
        min: 0,
        max: 49,
        unit: "%",
        visibleIf: { id: "ratio", in: ["free"] },
      },
      {
        kind: "range",
        id: "right",
        label: { fr: "Droite", en: "Right" },
        default: 0,
        min: 0,
        max: 49,
        unit: "%",
        visibleIf: { id: "ratio", in: ["free"] },
      },
      {
        kind: "select",
        id: "focus",
        label: { fr: "Point d'intérêt", en: "Focus area" },
        default: "center",
        choices: [
          { value: "center", label: { fr: "Centre", en: "Centre" } },
          { value: "top", label: { fr: "Haut", en: "Top" } },
          { value: "bottom", label: { fr: "Bas", en: "Bottom" } },
          { value: "left", label: { fr: "Gauche", en: "Left" } },
          { value: "right", label: { fr: "Droite", en: "Right" } },
        ],
        visibleIf: { id: "ratio", in: ["1:1", "4:3", "3:2", "16:9", "9:16", "2:3"] },
      },
    ],
  },
  {
    id: "image-rotate",
    category: "image",
    icon: "rotate-cw",
    accent: "image",
    title: { fr: "Pivoter / retourner", en: "Rotate / flip" },
    blurb: {
      fr: "Redressez une photo ou retournez-la en miroir.",
      en: "Straighten a photo or mirror it.",
    },
    description: {
      fr: "Rotation libre à 90° ou angle précis, miroir horizontal et vertical.",
      en: "Free 90° or exact-angle rotation, horizontal and vertical mirroring.",
    },
    accept: IMAGE_EXTENSIONS,
    acceptLabel: imagesAcceptLabel,
    multiple: true,
    minFiles: 1,
    options: [
      {
        kind: "select",
        id: "angle",
        label: { fr: "Angle", en: "Angle" },
        default: "90",
        choices: [
          { value: "90", label: { fr: "90° horaire", en: "90° clockwise" } },
          { value: "180", label: { fr: "180°", en: "180°" } },
          { value: "270", label: { fr: "90° antihoraire", en: "90° counter-clockwise" } },
          { value: "custom", label: { fr: "Angle personnalisé", en: "Custom angle" } },
        ],
      },
      {
        kind: "number",
        id: "customAngle",
        label: { fr: "Angle précis", en: "Exact angle" },
        default: 15,
        min: -180,
        max: 180,
        unit: "°",
        visibleIf: { id: "angle", in: ["custom"] },
      },
      {
        kind: "toggle",
        id: "flipH",
        label: { fr: "Miroir horizontal", en: "Flip horizontally" },
        default: false,
      },
      {
        kind: "toggle",
        id: "flipV",
        label: { fr: "Miroir vertical", en: "Flip vertically" },
        default: false,
      },
    ],
  },
  {
    id: "image-watermark",
    category: "image",
    icon: "stamp",
    accent: "image",
    title: { fr: "Filigrane image", en: "Image watermark" },
    blurb: {
      fr: "Ajoutez votre logo ou votre texte sur un lot de photos.",
      en: "Add your logo or text to a batch of photos.",
    },
    description: {
      fr: "Position, opacité, taille et couleur : le filigrane s'adapte à chaque image.",
      en: "Position, opacity, size and colour: the watermark adapts to every image.",
    },
    accept: IMAGE_EXTENSIONS,
    acceptLabel: imagesAcceptLabel,
    multiple: true,
    minFiles: 1,
    options: [
      {
        kind: "cards",
        id: "mode",
        label: { fr: "Type", en: "Type" },
        default: "text",
        columns: 2,
        choices: [
          { value: "text", label: { fr: "Texte", en: "Text" } },
          { value: "image", label: { fr: "Logo", en: "Logo" } },
        ],
      },
      {
        kind: "text",
        id: "text",
        label: { fr: "Texte", en: "Text" },
        default: "© Mon nom",
        visibleIf: { id: "mode", in: ["text"] },
      },
      {
        kind: "file",
        id: "image",
        label: { fr: "Logo", en: "Logo" },
        default: "",
        accept: "image/png,image/jpeg,image/webp,image/svg+xml",
        purpose: "stamp",
        visibleIf: { id: "mode", in: ["image"] },
      },
      {
        kind: "select",
        id: "position",
        label: { fr: "Position", en: "Position" },
        default: "bottom-right",
        choices: [
          { value: "top-left", label: { fr: "Haut gauche", en: "Top left" } },
          { value: "top-right", label: { fr: "Haut droite", en: "Top right" } },
          { value: "bottom-left", label: { fr: "Bas gauche", en: "Bottom left" } },
          { value: "bottom-right", label: { fr: "Bas droite", en: "Bottom right" } },
          { value: "center", label: { fr: "Centre", en: "Centre" } },
          { value: "tile", label: { fr: "Mosaïque", en: "Tiled" } },
        ],
      },
      {
        kind: "range",
        id: "opacity",
        label: { fr: "Opacité", en: "Opacity" },
        default: 40,
        min: 5,
        max: 100,
        unit: "%",
      },
      {
        kind: "range",
        id: "size",
        label: { fr: "Taille", en: "Size" },
        default: 15,
        min: 2,
        max: 80,
        unit: "%",
      },
      {
        kind: "color",
        id: "color",
        label: { fr: "Couleur du texte", en: "Text colour" },
        default: "#ffffff",
        visibleIf: { id: "mode", in: ["text"] },
      },
    ],
  },
  {
    id: "favicon",
    category: "image",
    icon: "star",
    accent: "image",
    title: { fr: "Générateur de favicon", en: "Favicon generator" },
    blurb: {
      fr: "Une image suffit pour obtenir favicon.ico, PNG et manifeste de site.",
      en: "One image is enough to get favicon.ico, PNGs and a site manifest.",
    },
    description: {
      fr: "Génère tous les formats attendus par les navigateurs, prêts à déposer dans votre projet.",
      en: "Generates every format browsers expect, ready to drop into your project.",
    },
    accept: ["png", "jpg", "jpeg", "webp", "svg", "avif", "tiff", "bmp", "gif", "heic"],
    acceptLabel: imagesAcceptLabel,
    multiple: false,
    minFiles: 1,
    badge: "new",
    options: [
      {
        kind: "color",
        id: "background",
        label: { fr: "Fond (si transparence)", en: "Background (if transparent)" },
        default: "#ffffff",
      },
      {
        kind: "toggle",
        id: "round",
        label: { fr: "Coins arrondis", en: "Rounded corners" },
        default: false,
      },
    ],
  },
  {
    id: "pdf-to-image",
    category: "image",
    icon: "images",
    accent: "image",
    title: { fr: "PDF en images", en: "PDF to images" },
    blurb: {
      fr: "Exportez vos pages en JPG, PNG ou WEBP, une archive ZIP prête à l'emploi.",
      en: "Export your pages as JPG, PNG or WEBP in a ready-to-use ZIP.",
    },
    description: {
      fr: "Choisissez le format, la résolution et les pages à exporter.",
      en: "Choose the format, resolution and pages to export.",
    },
    accept: ["pdf"],
    acceptLabel: pdfAcceptLabel,
    multiple: false,
    minFiles: 1,
    options: [
      {
        kind: "select",
        id: "format",
        label: { fr: "Format", en: "Format" },
        default: "jpg",
        choices: [
          { value: "jpg", label: { fr: "JPG", en: "JPG" } },
          { value: "png", label: { fr: "PNG", en: "PNG" } },
          { value: "webp", label: { fr: "WEBP", en: "WEBP" } },
        ],
      },
      {
        kind: "range",
        id: "dpi",
        label: { fr: "Résolution", en: "Resolution" },
        default: 150,
        min: 72,
        max: 400,
        step: 2,
        unit: "dpi",
      },
      {
        kind: "range",
        id: "quality",
        label: { fr: "Qualité", en: "Quality" },
        default: 90,
        min: 30,
        max: 100,
        unit: "%",
        visibleIf: { id: "format", in: ["jpg", "webp"] },
      },
      {
        kind: "pages",
        id: "ranges",
        label: { fr: "Pages", en: "Pages" },
        default: "",
        placeholder: "",
      },
    ],
  },
];

export const TOOL_BY_ID: Record<string, ToolDef> = Object.fromEntries(
  TOOLS.map((tool) => [tool.id, tool]),
);

export function toolEngineId(tool: ToolDef): string {
  return tool.engine ?? tool.id;
}

export function defaultOptions(tool: ToolDef): OptionValues {
  const values: OptionValues = {};
  for (const option of tool.options ?? []) {
    values[option.id] = option.default as string | number | boolean;
  }
  return values;
}

export function optionLabel(option: OptionDef, locale: Locale): string {
  return option.label[locale];
}
