-- REEBS v1.0.0 R4.1: stock fields for the Stock rebuild. All additive.
--
-- "showOnWebsite" (owner decision D1, RB-09): whether the public website may
--   list the item. It starts false for every row. A separate, reviewed backfill
--   (scripts/backfills/backfillShowOnWebsite.mjs) marks the items the website
--   shows today, and only then does the public catalogue start filtering on it.
-- "unit" (RB-12): the unit stock is counted in. Every existing item is "each".
-- "ownership" (owner decision #5): owned or outsourced, stored instead of
--   inferred from supplier links, so an owned item with a top-up supplier can
--   stay owned. The backfill below copies today's rule exactly.
--
-- No row is deleted, and no stock, price, reservation or timestamp changes.
-- Rollback: redeploy the previous code (it ignores these columns); the columns
-- can then be dropped in a reviewed migration if they are not wanted.

ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "showOnWebsite" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "unit" TEXT NOT NULL DEFAULT 'each';
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "ownership" TEXT NOT NULL DEFAULT 'owned';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_ownership_check') THEN
    ALTER TABLE "product"
      ADD CONSTRAINT "product_ownership_check" CHECK ("ownership" IN ('owned', 'outsourced'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "product_organizationId_showOnWebsite_idx"
  ON "product" ("organizationId", "showOnWebsite");

-- Today the Stock page labels an item "Outsourced" when it has a supplier link
-- or a primary supplier, unless it is a Water item (Admin.jsx getInventorySegment,
-- inventory.js vendorIds). Mark exactly those rows. Water items are out of scope
-- and keep the default.
UPDATE "product" p
SET "ownership" = 'outsourced'
WHERE p."ownership" = 'owned'
  AND UPPER(COALESCE(p."sourceCategoryCode", '')) <> 'WATER'
  AND NOT EXISTS (
    SELECT 1 FROM "waterProductConfig" w
    WHERE w."organizationId" = p."organizationId"
      AND w."inventoryProductId" = p.id
      AND w."isActive" = TRUE
  )
  AND (
    COALESCE(p."vendorId", 0) > 0
    OR EXISTS (
      SELECT 1 FROM "productVendorLink" l
      WHERE l."organizationId" = p."organizationId"
        AND l."productId" = p.id
    )
  );
