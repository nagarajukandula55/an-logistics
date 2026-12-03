const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const matrixMod = { exports: {} };
const matrixSource = fs.readFileSync(path.join(__dirname, '..', 'src/lib/rate-matrix-html.ts'), 'utf8');
vm.runInNewContext(ts.transpileModule(matrixSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: matrixMod, exports: matrixMod.exports });

const moduleRef = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/quotation-html.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, { module: moduleRef, exports: moduleRef.exports, require: name => name === '@/lib/rate-matrix-html' ? matrixMod.exports : ({ AN_LOGISTICS_DETAILS: { brand: 'AN Logistics', address: 'India', gstin: 'TEST', email: 'test@example.com' }, DTDC_SERVICE_RULES: { GST_RATE_PERCENT: 18, AIR_VOLUMETRIC_DIVISOR: 5000, SURFACE_VOLUMETRIC_DIVISOR: 4750 } }) });

test('proposal preview includes selected rate service, pincode TAT, missing rows and non-final notice', () => {
  const html = moduleRef.exports.renderQuotationHtml({
    quoteNumber: 'ANP-1', customerName: 'Test Customer', courierName: 'DTDC', terms: 'Review after discussion',
    rates: [{ category: 'Branch', schedule: 'Express', serviceCode: 'EXPRESS', zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 0.5, weightBasis: 'FLAT', price: 42 }],
    tat: { coverageScope: 'WITHIN_STATE', destinationState: 'Telangana', originPincode: '535001', requestedPincodes: ['530001', '560001'], rows: [{ destinationPincode: '530001', serviceCode: 'EXPRESS', tatDays: 2 }] },
  });
  assert.match(html, /Express/);
  assert.match(html, /530001/);
  assert.match(html, /560001.*TAT needs confirmation|TAT needs confirmation for: 560001/);
  assert.match(html, /final rates/i);
  assert.match(html, /42\.00/);
  assert.match(html, /within Telangana/);
  assert.match(html, /Lane/);
});

test('an older custom quotation template cannot silently omit selected rates or TAT', () => {
  const html = moduleRef.exports.renderQuotationHtml({
    quoteNumber: 'ANP-2', customerName: 'Prospect', courierName: 'DTDC', terms: 'Discussion only',
    rates: [{ zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 1, price: 75 }],
    tat: { requestedPincodes: ['530001'], rows: [{ destinationPincode: '530001', tatDays: 2 }] },
    templateHtml: '<html><body><h1>{{CUSTOMER_NAME}}</h1></body></html>',
  });
  assert.match(html, /Lane/);
  assert.match(html, /75\.00/);
  assert.match(html, /530001/);
  assert.match(html, /final rates/i);
});

test('rate schedule renders lanes as rows and weights as columns in quotation and agreement', () => {
  const rates = [
    { courierName: 'DTDC', serviceCode: 'SURFACE_CARGO', schedule: 'South Zone', zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 5, price: 50 },
    { courierName: 'DTDC', serviceCode: 'SURFACE_CARGO', schedule: 'South Zone', zone: 'LOCAL', minWeightKg: 5, maxWeightKg: 10, price: 45 },
    { courierName: 'DTDC', serviceCode: 'SURFACE_CARGO', schedule: 'South Zone', zone: 'REGION', minWeightKg: 0, maxWeightKg: 5, price: 79 },
  ];
  const html = moduleRef.exports.renderQuotationHtml({ quoteNumber: 'TEST', customerName: 'Client', courierName: 'DTDC', terms: 'Discussion', rates });
  const table = html.match(/<table[^>]*>.*?<\/table>/s)[0];
  assert.match(table, /0-5 kg.*5-10 kg.*LOCAL.*50\.00.*45\.00.*REGION.*79\.00.*-/s);
  const agreement = moduleRef.exports.renderAgreementTemplateHtml({ templateHtml: '{{RATE_TABLE}}', title: 'Agreement', customerName: 'Client', courierName: 'DTDC', referenceNumber: 'AG-1', terms: 'Confirmed', rates });
  assert.match(agreement, /0-5 kg.*5-10 kg.*REGION/s);
});
