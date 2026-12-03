-- Correct workbook terms on existing MLB matrices without replacing rate rows
-- or finalized customer cards. The 55% uplift remains the selling FSC policy.
UPDATE "CourierCostRateMatrix"
SET "fuelSurchargePercent" = CASE
      WHEN "sourceSheet" LIKE 'Srinagar%' AND "serviceCode" = 'SURFACE_CARGO' THEN 23
      WHEN "sourceSheet" LIKE 'Srinagar%' THEN 21.5
      WHEN "serviceCode" IN ('SURFACE_CARGO', '7D', '7G') THEN 38
      ELSE 36.5
    END,
    "bookCost" = CASE
      WHEN "customerSegment" LIKE 'B2C_ECOM%' THEN 12
      ELSE "bookCost"
    END
WHERE "matrixType" = 'MLB_REVERSE'
  AND "sourceFile" LIKE 'Reverse pickup Multilocation Business%';
