const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('imported MLB FSC and known B2C book cost match workbook service sections', () => {
  const matrices = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'prisma/rate-data/dtdc-rates.json'), 'utf8')).matrices.filter(m => m.matrixType === 'MLB_REVERSE');
  for (const matrix of matrices) {
    const expectedFsc = matrix.sourceSheet.startsWith('Srinagar') ? matrix.serviceCode === 'SURFACE_CARGO' ? 23 : 21.5 : ['SURFACE_CARGO', '7D', '7G'].includes(matrix.serviceCode) ? 38 : 36.5;
    assert.equal(matrix.fuelSurchargePercent, expectedFsc, matrix.name);
    assert.equal(matrix.pickupChargePerKg, 7, matrix.name);
    assert.equal(matrix.pickupMinimumCharge, 35, matrix.name);
    if (matrix.customerSegment.startsWith('B2C_ECOM')) assert.equal(matrix.bookCost, 12, matrix.name);
  }
});
