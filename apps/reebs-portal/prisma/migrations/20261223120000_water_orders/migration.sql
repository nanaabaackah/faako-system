-- REEBS Water orders (RW-01, decision D2).
-- An order is a header; each existing "waterSale" row becomes one line.
-- Every existing sale gets an order with the SAME id, so order numbers, payment
-- applications (payableType WATER_ORDER, payableId = sale line id), customer
-- credit and corrections are untouched. No financial values are rewritten.
--
-- "orderId" stays nullable here so an API instance still running the previous
-- release during a rollout can keep saving sales; readers use
-- COALESCE("orderId", id). A follow-up migration enforces NOT NULL once every
-- environment runs the order-aware API.
--
-- Rollback (before any multi-line order exists):
--   ALTER TABLE "waterSale" DROP COLUMN "orderId";
--   DROP TABLE "waterOrder";

CREATE TABLE "waterOrder" (
  "id" SERIAL PRIMARY KEY,
  "organizationId" INTEGER NOT NULL REFERENCES "organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "customerId" INTEGER,
  "customerName" TEXT,
  "saleChannel" TEXT NOT NULL DEFAULT 'retail',
  "paymentMethod" TEXT NOT NULL DEFAULT 'cash',
  "notes" TEXT,
  "date" TIMESTAMPTZ NOT NULL,
  "createdByUserId" INTEGER,
  "createdByName" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ,
  "updatedByUserId" INTEGER,
  "updatedByName" TEXT,
  "archivedAt" TIMESTAMPTZ,
  "archivedByUserId" INTEGER,
  "archivedByName" TEXT
);

INSERT INTO "waterOrder" (
  "id", "organizationId", "customerId", "customerName", "saleChannel", "paymentMethod",
  "notes", "date", "createdByUserId", "createdByName", "createdAt", "updatedAt",
  "updatedByUserId", "updatedByName", "archivedAt", "archivedByUserId", "archivedByName"
)
SELECT
  s."id", s."organizationId", s."customerId", s."customerName", s."saleChannel", s."paymentMethod",
  s."notes", s."date", s."createdByUserId", s."createdByName", s."createdAt", s."updatedAt",
  s."updatedByUserId", s."updatedByName", s."archivedAt", s."archivedByUserId", s."archivedByName"
FROM "waterSale" s
ORDER BY s."id";

-- New orders are numbered after every existing sale id, so a new order number
-- can never repeat an order number staff have already seen.
SELECT setval(
  pg_get_serial_sequence('"waterOrder"', 'id'),
  GREATEST(
    COALESCE((SELECT MAX("id") FROM "waterOrder"), 0),
    COALESCE((SELECT MAX("id") FROM "waterSale"), 0),
    1
  ),
  true
);

ALTER TABLE "waterSale" ADD COLUMN "orderId" INTEGER REFERENCES "waterOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
UPDATE "waterSale" SET "orderId" = "id" WHERE "orderId" IS NULL;

CREATE INDEX "waterOrder_org_date_idx" ON "waterOrder"("organizationId", "date" DESC, "id" DESC);
CREATE INDEX "waterOrder_org_customer_idx" ON "waterOrder"("organizationId", "customerId");
CREATE INDEX "waterSale_org_order_idx" ON "waterSale"("organizationId", "orderId");
