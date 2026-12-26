const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const ts = require('typescript');
const mod = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, '../src/lib/managed-import.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const fields = { exports: {} };
const fieldsSource = fs.readFileSync(path.join(__dirname, '../src/lib/managed-import-fields.ts'), 'utf8');
vm.runInNewContext(ts.transpileModule(fieldsSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { module: fields, exports: fields.exports });
vm.runInNewContext(code, { module: mod, exports: mod.exports, require: name => name === '@/lib/managed-import-fields' ? fields.exports : require(name), Buffer, Date });
const { readManagedImport, importDate, mapManagedColumns } = mod.exports;

// Minimal ZIP with a central directory, matching the parts consumed by the reader.
function zip(entries) {
  const locals = [], central = []; let offset = 0;
  for (const [name, value] of entries) {
    const n = Buffer.from(name), raw = Buffer.from(value), compressed = zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(compressed.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(offset, 42);
    locals.push(local, n, compressed); central.push(dir, n); offset += local.length + n.length + compressed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

test('CSV handles quoted fields, CRLF and normalized headers', () => {
  const rows = readManagedImport('bookings.csv', Buffer.from('AWB,Location Code,Destination\r\nABC123,VJA-01,"City, State"\r\n'));
  assert.equal(rows[0].location_code, 'VJA-01'); assert.equal(rows[0].destination, 'City, State');
});
test('XLSX reads inline and shared strings from first sheet', () => {
  const file = zip([
    ['xl/sharedStrings.xml', '<sst><si><t>awb</t></si><si><t>ABC123</t></si></sst>'],
    ['xl/worksheets/sheet1.xml', '<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>status</t></is></c></row><row><c r="A2" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>IN_TRANSIT</t></is></c></row></worksheet>'],
  ]);
  const rows = readManagedImport('tracking.xlsx', file);
  assert.equal(rows[0].awb, 'ABC123'); assert.equal(rows[0].status, 'IN_TRANSIT');
});
test('rejects malformed files, duplicate headers and formulas', () => {
  assert.throws(() => readManagedImport('bad.xlsx', Buffer.from('bad')), /Invalid XLSX/);
  assert.throws(() => readManagedImport('bad.csv', Buffer.from('awb,awb\nA,B')), /Duplicate/);
  const file = zip([['xl/worksheets/sheet1.xml', '<row><c r="A1"><f>1+1</f><v>2</v></c></row>']]);
  assert.throws(() => readManagedImport('bad.xlsx', file), /Formulas/);
});
test('dates accept ISO and Excel serials and reject invalid dates', () => {
  assert.equal(importDate('25569').toISOString(), '1970-01-01T00:00:00.000Z');
  assert.equal(importDate('2026-12-26T10:30:00+05:30').toISOString(), '2026-12-26T05:00:00.000Z');
  assert.equal(importDate('2026-02-30'), null); assert.equal(importDate('26/12/2026'), null);
});
test('column mapping accepts carrier headers and rejects unknown or repeated sources', () => {
  const rows = readManagedImport('tracking.csv', Buffer.from('Consignment No,Current Status\nABC123,DELIVERED'));
  const mapped = mapManagedColumns(rows, 'tracking', JSON.stringify({ awb: 'consignment_no', status: 'current_status' }));
  assert.equal(mapped[0].awb, 'ABC123'); assert.equal(mapped[0].status, 'DELIVERED');
  assert.throws(() => mapManagedColumns(rows, 'tracking', '{"awb":"missing"}'));
  assert.throws(() => mapManagedColumns(rows, 'tracking', '{"awb":"consignment_no","status":"consignment_no"}'));
});
