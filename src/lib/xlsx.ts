/**
 * Planilla Excel (.xlsx) mínima, sin dependencias: una hoja, encabezado en negrita y fijo, filtros,
 * fechas como fechas reales (hora de Chile) y números como números. Un .xlsx es un ZIP de archivos XML.
 */
import { deflateRawSync } from "node:zlib";

export type XlsxCell = string | number | boolean | Date | null | undefined;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP con compresión deflate (formato que exige Office). */
function zip(files: { name: string; data: string }[]): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const raw = Buffer.from(f.data, "utf8");
    const packed = deflateRawSync(raw);
    const crc = crc32(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    head.writeUInt16LE(8, 8); // deflate
    head.writeUInt32LE(0, 10); // fecha y hora del archivo: sin fecha
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(name.length, 26);
    local.push(head, name, packed);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(8, 10);
    dir.writeUInt32LE(0, 12);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(packed.length, 20);
    dir.writeUInt32LE(raw.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += head.length + name.length + packed.length;
  }
  const dirBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dirBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, dirBuf, end]);
}

/** Quita caracteres que XML no admite y escapa los especiales. */
function xml(s: string): string {
  return s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function columnName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Minutos que la zona horaria va adelantada a UTC en ese instante. */
function zoneOffsetMinutes(at: Date, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return Math.round((Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - at.getTime()) / 60_000);
}

/** Número de serie de fecha de Excel (días desde 1899-12-30) en la hora local de la zona. Exportado para pruebas. */
export function excelDate(d: Date, timeZone: string): number {
  const local = d.getTime() + zoneOffsetMinutes(d, timeZone) * 60_000;
  return local / 86_400_000 + 25_569;
}

const MAX_CELL = 32_767;

export interface XlsxSheet {
  name: string;
  headers: string[];
  rows: XlsxCell[][];
}

/** Planilla de una sola hoja. */
export function buildXlsx(opts: { sheetName: string; headers: string[]; rows: XlsxCell[][]; timeZone?: string }): Buffer {
  return buildXlsxWorkbook({ sheets: [{ name: opts.sheetName, headers: opts.headers, rows: opts.rows }], timeZone: opts.timeZone });
}

/** Nombre de hoja válido para Excel: sin los caracteres [ ] : * ? / \ y de hasta 31 caracteres. */
function safeSheetName(name: string): string {
  const clean = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31);
  return clean || "Hoja";
}

function sheetXml(sheet: XlsxSheet, tz: string): string {
  const lastCol = columnName(Math.max(sheet.headers.length, 1) - 1);
  const widths = sheet.headers.map((h, i) => {
    const longest = Math.max(h.length, ...sheet.rows.slice(0, 500).map((r) => (r[i] instanceof Date ? 16 : String(r[i] ?? "").length)));
    return Math.min(Math.max(longest + 2, 8), 60);
  });

  const cellXml = (v: XlsxCell, ref: string, header = false): string => {
    if (v === null || v === undefined || v === "") return "";
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : `<c r="${ref}" s="2"><v>${excelDate(v, tz)}</v></c>`;
    if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : "";
    const text = typeof v === "boolean" ? (v ? "Sí" : "No") : v.slice(0, MAX_CELL);
    return `<c r="${ref}" t="inlineStr"${header ? ' s="1"' : ""}><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
  };
  const rowXml = (cells: XlsxCell[], n: number, header = false) =>
    `<row r="${n}">${cells.map((v, i) => cellXml(v, `${columnName(i)}${n}`, header)).join("")}</row>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join("")}</cols><sheetData>${rowXml(sheet.headers, 1, true)}${sheet.rows.map((r, i) => rowXml(r, i + 2)).join("")}</sheetData><autoFilter ref="A1:${lastCol}${sheet.rows.length + 1}"/></worksheet>`;
}

/** Libro con una o más hojas; cada hoja con encabezado en negrita y fijo, y filtros. */
export function buildXlsxWorkbook(opts: { sheets: XlsxSheet[]; timeZone?: string }): Buffer {
  const tz = opts.timeZone ?? "America/Santiago";
  const sheets: XlsxSheet[] = opts.sheets.length > 0 ? opts.sheets : [{ name: "Hoja", headers: [""], rows: [] }];
  const used = new Set<string>();
  const names = sheets.map((s, i) => {
    let name = safeSheetName(s.name);
    if (used.has(name.toLowerCase())) name = `${name.slice(0, 26)} (${i + 1})`;
    used.add(name.toLowerCase());
    return name;
  });

  const sheetOverrides = sheets
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join("");
  const sheetEntries = names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
  const definedNames = sheets
    .map((s, i) => {
      const lastCol = columnName(Math.max(s.headers.length, 1) - 1);
      const quoted = xml(names[i]!.replace(/'/g, "''"));
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${quoted}'!$A$1:$${lastCol}$${s.rows.length + 1}</definedName>`;
    })
    .join("");
  const sheetRels = sheets
    .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
    .join("");

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd-mm-yyyy hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  return zip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetOverrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEntries}</sheets><definedNames>${definedNames}</definedNames></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetRels}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s, tz) })),
    { name: "xl/styles.xml", data: styles },
  ]);
}
