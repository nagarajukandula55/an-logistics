import { inflateRawSync } from "node:zlib";
import { managedImportFields } from "@/lib/managed-import-fields";

const MAX_FILE = 4 * 1024 * 1024;
const MAX_XML = 8 * 1024 * 1024;
const MAX_ROWS = 1001;
export function mapManagedColumns(rows: Record<string, string>[], kind: keyof typeof managedImportFields, raw: string | null) {
  if (!raw) return rows;
  let mapping: Record<string, unknown>;
  try { mapping = JSON.parse(raw); } catch { throw new Error("Invalid column mapping."); }
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw new Error("Invalid column mapping.");
  const fields: readonly string[] = managedImportFields[kind];
  const headers = new Set(Object.keys(rows[0] ?? {}));
  for (const [target, source] of Object.entries(mapping)) {
    if (!fields.includes(target) || typeof source !== "string" || (source && !headers.has(source))) throw new Error("Invalid column mapping.");
  }
  const selected = Object.values(mapping).filter(Boolean);
  if (new Set(selected).size !== selected.length) throw new Error("Map each source column only once.");
  return rows.map(row => Object.fromEntries(fields.map(field => [field, typeof mapping[field] === "string" ? row[mapping[field] as string] ?? "" : ""])));
}

function xmlText(value: string) {
  return value.replace(/<[^>]*>/g, "").replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) => {
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (entity[0] !== "#") return named[entity.toLowerCase()] ?? "";
    const n = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  }).trim();
}

// Read only the first worksheet and shared strings. Bound decompression before reading untrusted ZIP entries.
function workbookRows(bytes: Buffer): string[][] {
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("Invalid XLSX archive.");
  const count = bytes.readUInt16LE(end + 10);
  if (count > 500) throw new Error("Workbook contains too many entries.");
  let offset = bytes.readUInt32LE(end + 16);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error("Invalid workbook directory.");
    const method = bytes.readUInt16LE(offset + 10), size = bytes.readUInt32LE(offset + 20), expanded = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28), extra = bytes.readUInt16LE(offset + 30), comment = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    if (name === "xl/worksheets/sheet1.xml" || name === "xl/sharedStrings.xml") {
      if (expanded > MAX_XML || local + 30 > bytes.length || bytes.readUInt32LE(local) !== 0x04034b50) throw new Error("Workbook entry is invalid or too large.");
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      if (start + size > bytes.length) throw new Error("Invalid workbook entry.");
      const compressed = bytes.subarray(start, start + size);
      const data = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed, { maxOutputLength: MAX_XML }) : null;
      if (!data || data.length > MAX_XML || data.length !== expanded) throw new Error("Unsupported workbook entry.");
      files.set(name, data.toString("utf8"));
    }
    offset += 46 + nameLength + extra + comment;
  }
  const sheet = files.get("xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error("First worksheet not found.");
  const shared = (files.get("xl/sharedStrings.xml")?.match(/<si(?:\s[^>]*)?>[\s\S]*?<\/si>/g) ?? []).map(xmlText);
  const rows: string[][] = [];
  for (const row of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= MAX_ROWS) throw new Error("Maximum 1,000 data rows per import.");
    const cells: string[] = [];
    for (const cell of row[1].matchAll(/<c\b([^>]*?)>([\s\S]*?)<\/c>/g)) {
      if (/<f\b/.test(cell[2])) throw new Error("Formulas are not supported. Paste values first.");
      const ref = cell[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      if (!ref) continue;
      let col = 0;
      for (const letter of ref) col = col * 26 + letter.charCodeAt(0) - 64;
      if (col > 40) throw new Error("Maximum 40 columns per import.");
      const raw = cell[2].match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? cell[2].match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "";
      cells[col - 1] = /\bt="s"/.test(cell[1]) ? shared[Number(raw)] ?? "" : xmlText(raw);
    }
    rows.push(Array.from(cells, value => value ?? ""));
  }
  return rows;
}

function csvRows(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n" || c === "\r")) {
      row.push(field); field = "";
      if (row.length > 40) throw new Error("Maximum 40 columns per import.");
      if (c !== ",") { if (c === "\r" && text[i + 1] === "\n") i++; rows.push(row); row = []; }
    } else field += c;
    if (rows.length > MAX_ROWS) throw new Error("Maximum 1,000 data rows per import.");
  }
  if (quoted) throw new Error("Unclosed CSV quote.");
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

export function readManagedImport(name: string, bytes: Buffer): Record<string, string>[] {
  if (bytes.length > MAX_FILE) throw new Error("File must be 4 MB or smaller.");
  const rows = name.toLowerCase().endsWith(".xlsx") ? workbookRows(bytes) : name.toLowerCase().endsWith(".csv") ? csvRows(bytes.toString("utf8").replace(/^\uFEFF/, "")) : null;
  if (!rows) throw new Error("Upload an XLSX or CSV file.");
  const nonempty = rows.filter(row => row.some(cell => cell.trim()));
  if (nonempty.length < 2 || nonempty.length > MAX_ROWS) throw new Error("Provide a header and 1–1,000 data rows.");
  const headers = nonempty[0].map(value => value.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) throw new Error("Duplicate column headers.");
  return nonempty.slice(1).map(row => Object.fromEntries(headers.filter(Boolean).map(key => [key, (row[headers.indexOf(key)] ?? "").trim()])));
}

export function importDate(value: string): Date | null {
  // Excel serial dates are interpreted as UTC. Text dates must be ISO dates or timestamps with an offset.
  if (/^\d{4,5}(\.\d+)?$/.test(value)) {
    const n = Number(value); if (n < 25569 || n > 100000) return null;
    return new Date(Math.round((n - 25569) * 86400000));
  }
  if (!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value)) return null;
  const day = value.slice(0, 10);
  const calendar = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== day) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}
