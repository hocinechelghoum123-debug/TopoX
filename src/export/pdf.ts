// True on-device PDF generation (P1 TOPOX).
//
// Method: each A4 page is drawn on a <canvas> with the self-hosted
// IBM Plex Sans Arabic font, so Arabic shaping/RTL is done by the
// browser's text engine and always renders correctly; pages are then
// embedded as JPEG images in a hand-written PDF 1.4 container.
// (A text-based PDF would need Arabic shaping + font subsetting,
// which no lightweight on-device library does reliably.)

import { downloadBytes } from "./xlsx";

export interface PdfPrintProfile {
  companyName?: string;
  logoUrl?: string | null;
  paper?: "A4" | "A3" | "Letter";
  orientation?: "auto" | "portrait" | "landscape";
  monochrome?: boolean;
}

export interface PdfSection {
  heading?: string;
  /** Photo/diagram drawn full-width (benchmark sheet). */
  image?: { src: string; caption?: string };
  /** Label/value rows. */
  rows?: [string, string][];
  /** Wide table (e.g. traverse adjustment); landscape when > 7 columns. */
  table?: { headers: string[]; rows: string[][]; totals?: string[] };
  note?: string;
}

export interface PdfReport {
  title: string;
  subtitle: string;
  /** Meta lines under the header (project, client, date, reference…). */
  meta: [string, string][];
  sections: PdfSection[];
  signatureLabel: string;
  footerText: string;
  rtl: boolean;
  /** Smart Print: company identity, paper, orientation, monochrome. */
  print?: PdfPrintProfile;
}

const GREEN = "#0B5D3B";
const GREEN_DARK = "#083F28";
const YELLOW = "#F5C400";
const INK = "#10231A";
const DIM = "#4D6357";
const LINE = "#CFE0D4";
const BAND = "#F3F8F3";
const FONT = "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif";

// Page sizes in points; canvas rendered at 2.5× (~180 dpi on A4).
const SCALE = 2.5;
const PAPER_SIZES = {
  A4: { w: 595, h: 842 },
  A3: { w: 842, h: 1191 },
  Letter: { w: 612, h: 792 },
} as const;
const PORTRAIT = PAPER_SIZES.A4;
const LANDSCAPE = { w: 842, h: 595 };
const MARGIN = 42;

interface Page {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  landscape: boolean;
  y: number;
}

function hasArabic(s: string): boolean {
  return /[\u0600-\u06FF]/.test(s);
}

class PdfBuilder {
  private pages: Page[] = [];
  private report: PdfReport;
  private pageNo = 0;
  private images: Map<string, HTMLImageElement>;

  constructor(
    report: PdfReport, pageOffset = 0,
    images: Map<string, HTMLImageElement> = new Map(),
  ) {
    this.report = report;
    this.pageNo = pageOffset;
    this.images = images;
  }

  private get mono(): boolean {
    return this.report.print?.monochrome === true;
  }
  private get green(): string { return this.mono ? "#111111" : GREEN; }
  private get greenDark(): string { return this.mono ? "#000000" : GREEN_DARK; }
  private get yellow(): string { return this.mono ? "#555555" : YELLOW; }
  private get ink(): string { return this.mono ? "#000000" : INK; }
  private get dim(): string { return this.mono ? "#333333" : DIM; }
  private get line(): string { return this.mono ? "#999999" : LINE; }
  private get band(): string { return this.mono ? "#F2F2F2" : BAND; }

  get pageCount(): number {
    return this.pages.length;
  }

  private newPage(requestedLandscape = false): Page {
    const orientation = this.report.print?.orientation ?? "auto";
    const landscape = orientation === "landscape" ? true
      : orientation === "portrait" ? false
      : requestedLandscape;
    const paper = PAPER_SIZES[this.report.print?.paper ?? "A4"];
    const size = landscape ? { w: paper.h, h: paper.w } : paper;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(size.w * SCALE);
    canvas.height = Math.round(size.h * SCALE);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unavailable");
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, size.w, size.h);
    const page: Page = { canvas, ctx, w: size.w, h: size.h, landscape, y: MARGIN };
    this.pages.push(page);
    this.pageNo += 1;
    this.drawHeader(page);
    return page;
  }

  private get page(): Page {
    const p = this.pages[this.pages.length - 1];
    if (!p) return this.newPage();
    return p;
  }

  /** Ensure `need` points of vertical space, else start a new page. */
  private ensure(need: number, landscape = false): Page {
    const p = this.page;
    if (p.landscape !== landscape || p.y + need > p.h - MARGIN - 26) {
      return this.newPage(landscape);
    }
    return p;
  }

  private drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
    const s = size / 64;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.lineCap = "round";
    ctx.strokeStyle = this.green;
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(10, 8); ctx.lineTo(54, 56); ctx.stroke();
    ctx.strokeStyle = this.yellow;
    ctx.beginPath(); ctx.moveTo(54, 8); ctx.lineTo(10, 56); ctx.stroke();
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = this.green;
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(32, 32, 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = this.yellow;
    ctx.beginPath(); ctx.arc(32, 32, 3.2, 0, Math.PI * 2); ctx.fill();
    const dot = (cx: number, cy: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fill();
    };
    dot(10, 8, this.yellow); dot(54, 8, this.green); dot(10, 56, this.green); dot(54, 56, this.yellow);
    ctx.restore();
  }

  private drawHeader(page: Page) {
    const { ctx } = page;
    const rtl = this.report.rtl;
    // Green band with yellow rule, logo + wordmark.
    ctx.fillStyle = this.green;
    ctx.fillRect(0, 0, page.w, 64);
    ctx.fillStyle = this.yellow;
    ctx.fillRect(0, 64, page.w, 4);
    const logoSize = 42;
    const logoX = rtl ? page.w - MARGIN - logoSize : MARGIN;
    // White rounded tile behind the mark.
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.roundRect(logoX - 5, 8, logoSize + 10, logoSize + 10, 10);
    ctx.fill();
    const logoImg = this.report.print?.logoUrl
      ? this.images.get(this.report.print.logoUrl)
      : undefined;
    if (logoImg) {
      ctx.save();
      if (this.mono) ctx.filter = "grayscale(1)";
      ctx.beginPath();
      ctx.roundRect(logoX, 13, logoSize, logoSize, 8);
      ctx.clip();
      ctx.drawImage(logoImg, logoX, 13, logoSize, logoSize);
      ctx.restore();
    } else {
      this.drawLogo(ctx, logoX, 13, logoSize);
    }
    ctx.textBaseline = "middle";
    const textX = rtl ? logoX - 14 : logoX + logoSize + 16;
    ctx.textAlign = rtl ? "right" : "left";
    const company = this.report.print?.companyName?.trim();
    ctx.direction = company && hasArabic(company) ? "rtl" : "ltr";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 ${company && company.length > 22 ? 15 : 21}px ${FONT}`;
    ctx.fillText(company || "TOPOX", textX, 27, page.w - MARGIN * 2 - logoSize - 60);
    ctx.direction = rtl ? "rtl" : "ltr";
    ctx.font = `600 11.5px ${FONT}`;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText(this.report.subtitle, textX, 47);
    // Page number, opposite corner.
    ctx.textAlign = rtl ? "left" : "right";
    ctx.direction = "ltr";
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.fillText(`${this.pageNo}`, rtl ? MARGIN : page.w - MARGIN, 34);
    page.y = 88;
  }

  private drawFooter(page: Page, total: number, index: number) {
    const { ctx } = page;
    ctx.strokeStyle = this.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN, page.h - 34);
    ctx.lineTo(page.w - MARGIN, page.h - 34);
    ctx.stroke();
    ctx.textBaseline = "middle";
    ctx.font = `500 10px ${FONT}`;
    ctx.fillStyle = this.dim;
    ctx.direction = this.report.rtl ? "rtl" : "ltr";
    ctx.textAlign = this.report.rtl ? "right" : "left";
    ctx.fillText(
      this.report.footerText,
      this.report.rtl ? page.w - MARGIN : MARGIN,
      page.h - 22,
    );
    ctx.direction = "ltr";
    ctx.textAlign = this.report.rtl ? "left" : "right";
    ctx.fillText(
      `${index + 1} / ${total}`,
      this.report.rtl ? MARGIN : page.w - MARGIN,
      page.h - 22,
    );
  }

  /** Wrap text to a max width; returns lines. */
  private wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length === 0) return [""];
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !line) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  private text(
    page: Page, value: string, x: number, y: number,
    opts: { size?: number; bold?: boolean; color?: string; align?: CanvasTextAlign } = {},
  ) {
    const { ctx } = page;
    ctx.font = `${opts.bold ? 700 : 500} ${opts.size ?? 12.5}px ${FONT}`;
    ctx.fillStyle = opts.color ?? this.ink;
    ctx.textAlign = opts.align ?? (this.report.rtl ? "right" : "left");
    ctx.direction = hasArabic(value) ? "rtl" : "ltr";
    ctx.textBaseline = "middle";
    ctx.fillText(value, x, y);
  }

  titleBlock() {
    const page = this.ensure(90);
    const rtl = this.report.rtl;
    const x = rtl ? page.w - MARGIN : MARGIN;
    const width = page.w - MARGIN * 2;
    page.ctx.font = `700 20px ${FONT}`;
    const lines = this.wrap(page.ctx, this.report.title, width);
    for (const line of lines) {
      this.text(page, line, x, page.y + 12, { size: 20, bold: true, color: this.greenDark });
      page.y += 27;
    }
    page.y += 4;
    for (const [label, value] of this.report.meta) {
      const p = this.ensure(20);
      const lx = rtl ? p.w - MARGIN : MARGIN;
      const vx = rtl ? MARGIN : p.w - MARGIN;
      this.text(p, label, lx, p.y + 9, { size: 12, color: this.dim });
      this.text(p, value, vx, p.y + 9, {
        size: 12, bold: true, align: rtl ? "left" : "right",
      });
      p.y += 19;
    }
    page.y += 8;
    const p = this.page;
    p.ctx.strokeStyle = this.yellow;
    p.ctx.lineWidth = 2.5;
    p.ctx.beginPath();
    p.ctx.moveTo(MARGIN, p.y);
    p.ctx.lineTo(p.w - MARGIN, p.y);
    p.ctx.stroke();
    p.y += 14;
  }

  section(section: PdfSection) {
    if (section.table && section.table.headers.length > 7) {
      this.wideTable(section);
      return;
    }
    if (section.heading) {
      const page = this.ensure(34);
      const x = this.report.rtl ? page.w - MARGIN : MARGIN;
      this.text(page, section.heading, x, page.y + 10, {
        size: 15, bold: true, color: this.green,
      });
      page.y += 28;
    }
    if (section.image) this.sectionImage(section.image);
    for (const [label, value] of section.rows ?? []) {
      this.kvRow(label, value);
    }
    if (section.table) this.narrowTable(section.table);
    if (section.note) {
      const page = this.ensure(52);
      const width = page.w - MARGIN * 2;
      page.ctx.font = `500 11.5px ${FONT}`;
      const lines = this.wrap(page.ctx, section.note, width - 24);
      const boxH = lines.length * 17 + 18;
      const p = this.ensure(boxH + 8);
      p.ctx.fillStyle = this.band;
      p.ctx.strokeStyle = this.line;
      p.ctx.lineWidth = 1;
      p.ctx.beginPath();
      p.ctx.roundRect(MARGIN, p.y, width, boxH, 8);
      p.ctx.fill();
      p.ctx.stroke();
      const x = this.report.rtl ? p.w - MARGIN - 12 : MARGIN + 12;
      lines.forEach((line, i) => {
        this.text(p, line, x, p.y + 16 + i * 17, { size: 11.5, color: this.dim });
      });
      p.y += boxH + 12;
    }
  }

  private sectionImage(image: NonNullable<PdfSection["image"]>) {
    const img = this.images.get(image.src);
    if (!img || img.naturalWidth === 0) return;
    const width = this.page.w - MARGIN * 2;
    const ratio = img.naturalHeight / img.naturalWidth;
    const height = Math.min(width * ratio, 300);
    const drawW = height / ratio;
    const page = this.ensure(height + (image.caption ? 34 : 16));
    const x = MARGIN + (width - drawW) / 2;
    page.ctx.save();
    if (this.mono) page.ctx.filter = "grayscale(1)";
    page.ctx.beginPath();
    page.ctx.roundRect(x, page.y, drawW, height, 10);
    page.ctx.clip();
    page.ctx.drawImage(img, x, page.y, drawW, height);
    page.ctx.restore();
    page.ctx.strokeStyle = this.line;
    page.ctx.lineWidth = 1;
    page.ctx.beginPath();
    page.ctx.roundRect(x, page.y, drawW, height, 10);
    page.ctx.stroke();
    page.y += height + 8;
    if (image.caption) {
      const cx = this.report.rtl ? page.w - MARGIN : MARGIN;
      this.text(page, image.caption, cx, page.y + 7, { size: 11, color: this.dim });
      page.y += 22;
    }
  }

  private kvRow(label: string, value: string) {
    const rtl = this.report.rtl;
    const measure = this.page;
    const width = measure.w - MARGIN * 2;
    const labelW = width * 0.52;
    const valueW = width * 0.44;
    measure.ctx.font = `500 12.5px ${FONT}`;
    const labelLines = this.wrap(measure.ctx, label, labelW);
    measure.ctx.font = `700 12.5px ${FONT}`;
    const valueLines = this.wrap(measure.ctx, value, valueW);
    const rowH = Math.max(labelLines.length, valueLines.length) * 17 + 9;
    const page = this.ensure(rowH + 2);
    const lx = rtl ? page.w - MARGIN : MARGIN;
    const vx = rtl ? MARGIN : page.w - MARGIN;
    labelLines.forEach((line, i) => {
      this.text(page, line, lx, page.y + 13 + i * 17, { size: 12.5, color: this.dim });
    });
    valueLines.forEach((line, i) => {
      this.text(page, line, vx, page.y + 13 + i * 17, {
        size: 12.5, bold: true, align: rtl ? "left" : "right",
      });
    });
    page.y += rowH;
    page.ctx.strokeStyle = this.line;
    page.ctx.lineWidth = 0.7;
    page.ctx.beginPath();
    page.ctx.moveTo(MARGIN, page.y);
    page.ctx.lineTo(page.w - MARGIN, page.y);
    page.ctx.stroke();
    page.y += 3;
  }

  private narrowTable(table: NonNullable<PdfSection["table"]>) {
    const cols = table.headers.length;
    const page0 = this.page;
    const width = page0.w - MARGIN * 2;
    const colW = width / cols;
    const drawRow = (cells: string[], header: boolean, totals: boolean) => {
      const page = this.ensure(24);
      if (header || totals) {
        page.ctx.fillStyle = header ? this.green : (this.mono ? "#E5E5E5" : "#FFF6D6");
        page.ctx.fillRect(MARGIN, page.y, width, 22);
      }
      cells.forEach((cell, i) => {
        const x = this.report.rtl
          ? page.w - MARGIN - i * colW - 6
          : MARGIN + i * colW + 6;
        this.text(page, cell, x, page.y + 11, {
          size: 11, bold: header || totals || i === 0,
          color: header ? "#FFFFFF" : this.ink,
        });
      });
      page.y += 22;
      page.ctx.strokeStyle = this.line;
      page.ctx.lineWidth = 0.7;
      page.ctx.beginPath();
      page.ctx.moveTo(MARGIN, page.y);
      page.ctx.lineTo(page.w - MARGIN, page.y);
      page.ctx.stroke();
    };
    drawRow(table.headers, true, false);
    for (const row of table.rows) drawRow(row, false, false);
    if (table.totals?.length) drawRow(table.totals, false, true);
    this.page.y += 10;
  }

  private wideTable(section: PdfSection) {
    const table = section.table;
    if (!table) return;
    let page = this.ensure(120, true);
    if (section.heading) {
      const x = this.report.rtl ? page.w - MARGIN : MARGIN;
      this.text(page, section.heading, x, page.y + 10, {
        size: 15, bold: true, color: this.green,
      });
      page.y += 28;
    }
    const cols = table.headers.length;
    const width = page.w - MARGIN * 2;
    // First column (station) narrower; the rest share evenly.
    const firstW = width * 0.07;
    const restW = (width - firstW) / (cols - 1);
    const colX = (i: number) => MARGIN + (i === 0 ? 0 : firstW + (i - 1) * restW);
    const colW = (i: number) => (i === 0 ? firstW : restW);
    const drawRow = (cells: string[], header: boolean, totals: boolean) => {
      page = this.ensure(22, true);
      if (header || totals) {
        page.ctx.fillStyle = header ? this.green : (this.mono ? "#E5E5E5" : "#FFF6D6");
        page.ctx.fillRect(MARGIN, page.y, width, 20);
      }
      cells.forEach((cell, i) => {
        // Numeric table reads LTR regardless of UI language.
        page.ctx.font = `${header || totals || i === 0 ? 700 : 500} 9.5px ${FONT}`;
        page.ctx.fillStyle = header ? "#FFFFFF" : this.ink;
        page.ctx.textAlign = i === 0 ? "left" : "right";
        page.ctx.direction = hasArabic(cell) ? "rtl" : "ltr";
        page.ctx.textBaseline = "middle";
        const x = i === 0 ? colX(i) + 4 : colX(i) + colW(i) - 4;
        page.ctx.fillText(cell, x, page.y + 10, colW(i) - 6);
      });
      page.y += 20;
      page.ctx.strokeStyle = this.line;
      page.ctx.lineWidth = 0.6;
      page.ctx.beginPath();
      page.ctx.moveTo(MARGIN, page.y);
      page.ctx.lineTo(page.w - MARGIN, page.y);
      page.ctx.stroke();
    };
    drawRow(table.headers, true, false);
    for (const row of table.rows) drawRow(row, false, false);
    if (table.totals?.length) drawRow(table.totals, false, true);
    page.y += 12;
  }

  signature() {
    const page = this.ensure(84, this.page.landscape);
    page.y += 26;
    const rtl = this.report.rtl;
    const lineW = 210;
    const x1 = rtl ? page.w - MARGIN - lineW : MARGIN;
    this.text(page, this.report.signatureLabel, rtl ? page.w - MARGIN : MARGIN, page.y, {
      size: 12.5, color: this.dim,
    });
    page.ctx.strokeStyle = this.dim;
    page.ctx.lineWidth = 1;
    page.ctx.beginPath();
    page.ctx.moveTo(x1, page.y + 34);
    page.ctx.lineTo(x1 + lineW, page.y + 34);
    page.ctx.stroke();
    page.y += 48;
  }

  async finish(
    footerOffset = 0, footerTotal?: number,
  ): Promise<{ data: Uint8Array; w: number; h: number; landscape: boolean; pageW: number; pageH: number }[]> {
    const total = footerTotal ?? this.pages.length;
    this.pages.forEach((page, i) => this.drawFooter(page, total, footerOffset + i));
    const images: { data: Uint8Array; w: number; h: number; landscape: boolean; pageW: number; pageH: number }[] = [];
    for (const page of this.pages) {
      const blob = await new Promise<Blob | null>((resolve) =>
        page.canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new Error("pdf render failed");
      images.push({
        data: new Uint8Array(await blob.arrayBuffer()),
        w: page.canvas.width, h: page.canvas.height,
        landscape: page.landscape, pageW: page.w, pageH: page.h,
      });
    }
    return images;
  }
}

/** Assemble JPEG pages into a PDF 1.4 file with a correct xref table. */
export function assemblePdf(
  images: {
    data: Uint8Array; w: number; h: number; landscape: boolean;
    pageW?: number; pageH?: number;
  }[],
): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: Uint8Array) => {
    chunks.push(part);
    length += part.length;
  };
  const pushText = (s: string) => push(enc.encode(s));

  pushText("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  // Object layout: 1 catalog, 2 pages, then per page: page, content, image.
  const pageObj = (i: number) => 3 + i * 3;
  const contentObj = (i: number) => 4 + i * 3;
  const imageObj = (i: number) => 5 + i * 3;
  const totalObjects = 2 + images.length * 3;

  const beginObj = (n: number) => {
    offsets[n] = length;
    pushText(`${n} 0 obj\n`);
  };

  beginObj(1);
  pushText("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  beginObj(2);
  pushText(
    `<< /Type /Pages /Count ${images.length} /Kids [${
      images.map((_, i) => `${pageObj(i)} 0 R`).join(" ")
    }] >>\nendobj\n`,
  );
  images.forEach((img, i) => {
    const size = img.pageW && img.pageH
      ? { w: img.pageW, h: img.pageH }
      : img.landscape ? LANDSCAPE : PORTRAIT;
    beginObj(pageObj(i));
    pushText(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.w} ${size.h}] ` +
      `/Resources << /XObject << /Im${i} ${imageObj(i)} 0 R >> >> ` +
      `/Contents ${contentObj(i)} 0 R >>\nendobj\n`,
    );
    const content = `q ${size.w} 0 0 ${size.h} 0 0 cm /Im${i} Do Q\n`;
    beginObj(contentObj(i));
    pushText(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
    beginObj(imageObj(i));
    pushText(
      `<< /Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ` +
      `/Length ${img.data.length} >>\nstream\n`,
    );
    push(img.data);
    pushText("\nendstream\nendobj\n");
  });

  const xrefAt = length;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= totalObjects; n++) {
    xref += `${String(offsets[n] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  xref +=
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R ` +
    `/Info << /Title (TOPOX) /Creator (TOPOX) >> >>\n` +
    `startxref\n${xrefAt}\n%%EOF\n`;
  pushText(xref);

  const out = new Uint8Array(length);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/** Render one or more reports into a single PDF (each starts a new page). */
export async function buildReportsPdf(reports: PdfReport[]): Promise<Uint8Array> {
  try {
    await document.fonts.load(`700 20px ${FONT}`);
    await document.fonts.load(`500 12px ${FONT}`);
    await document.fonts.ready;
  } catch {
    // fall back to system fonts; shaping still handled by the browser
  }
  // Preload Smart Print logos and section photos (benchmark sheets).
  const imageSrcs = new Set<string>();
  for (const report of reports) {
    if (report.print?.logoUrl) imageSrcs.add(report.print.logoUrl);
    for (const section of report.sections) {
      if (section.image?.src) imageSrcs.add(section.image.src);
    }
  }
  const images = new Map<string, HTMLImageElement>();
  await Promise.all([...imageSrcs].map((src) => new Promise<void>((resolve) => {
    const img = new Image();
    img.onload = () => { images.set(src, img); resolve(); };
    img.onerror = () => resolve(); // sheet still prints without the photo
    img.src = src;
  })));
  const builders: PdfBuilder[] = [];
  let offset = 0;
  for (const report of reports) {
    const builder = new PdfBuilder(report, offset, images);
    builder.titleBlock();
    for (const section of report.sections) builder.section(section);
    builder.signature();
    builders.push(builder);
    offset += builder.pageCount;
  }
  const pageImages = [];
  let footerOffset = 0;
  for (const builder of builders) {
    pageImages.push(...(await builder.finish(footerOffset, offset)));
    footerOffset += builder.pageCount;
  }
  return assemblePdf(pageImages);
}

export async function downloadReportsPdf(
  filename: string, reports: PdfReport[],
): Promise<void> {
  const bytes = await buildReportsPdf(reports);
  downloadBytes(filename, bytes, "application/pdf");
}
