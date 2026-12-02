const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const moduleRef = { exports: {} };
const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/quotation-html.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(code, { module: moduleRef, exports: moduleRef.exports, require: () => ({ AN_LOGISTICS_DETAILS: { brand: 'AN Logistics', address: 'India', gstin: 'TEST', email: 'test@example.com' }, DTDC_SERVICE_RULES: { GST_RATE_PERCENT: 18, AIR_VOLUMETRIC_DIVISOR: 5000, SURFACE_VOLUMETRIC_DIVISOR: 4750 } }) });

test('proposal preview includes selected rate service, pincode TAT, missing rows and non-final notice', () => {
  const html = moduleRef.exports.renderQuotationHtml({
    quoteNumber: 'ANP-1', customerName: 'Test Customer', courierName: 'DTDC', terms: 'Review after discussion',
    rates: [{ category: 'Branch', schedule: 'Express', serviceCode: 'EXPRESS', zone: 'LOCAL', minWeightKg: 0, maxWeightKg: 0.5, weightBasis: 'FLAT', price: 42 }],
    tat: { originPincode: '535001', requestedPincodes: ['530001', '560001'], rows: [{ destinationPincode: '530001', serviceCode: 'EXPRESS', tatDays: 2 }] },
  });
  assert.match(html, /Branch \/ Express \/ EXPRESS/);
  assert.match(html, /530001/);
  assert.match(html, /560001.*TAT needs confirmation|TAT needs confirmation for: 560001/);
  assert.match(html, /not final/i);
  assert.match(html, /42\.00/);
});
