-- A refund recorded by mistake (wrong amount, or the money never left) is
-- corrected by its own immutable 'refund_reversal' row, which gives the credit
-- back. The refund stays in the history. Additive: existing rows are unchanged
-- and stay valid; only the allowed kinds and the link rule widen.
--
-- Rollback: code first. The previous release refuses (rather than misreads) a
-- ledger that holds a refund_reversal, so a plan with one shows an error until
-- this release is back. Undo the schema only while no refund_reversal rows
-- exist: drop the trigger and function below, then restore the two checks with
-- kind IN ('payment','reversal','refund') and (kind='reversal') = (reverses_id IS NOT NULL).
ALTER TABLE twe.travel_plan_payments
  DROP CONSTRAINT travel_plan_payments_kind_check,
  ADD CONSTRAINT travel_plan_payments_kind_check CHECK (kind IN ('payment','reversal','refund','refund_reversal'));

-- Migration 030 left the "a reversal links to what it reverses" check unnamed.
-- Find it by its definition so this cannot drop the wrong constraint, and stop
-- if it is not there exactly once.
DO $$
DECLARE
  found TEXT[];
BEGIN
  SELECT array_agg(c.conname) INTO found
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'twe.travel_plan_payments'::regclass AND c.contype = 'c'
    AND pg_catalog.pg_get_constraintdef(c.oid) = 'CHECK (((kind = ''reversal''::text) = (reverses_id IS NOT NULL)))';
  IF pg_catalog.cardinality(found) IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'Expected one reversal link check on twe.travel_plan_payments, found %', pg_catalog.coalesce(pg_catalog.cardinality(found), 0);
  END IF;
  EXECUTE pg_catalog.format('ALTER TABLE twe.travel_plan_payments DROP CONSTRAINT %I', found[1]);
END;
$$;
ALTER TABLE twe.travel_plan_payments ADD CONSTRAINT travel_plan_payments_reversal_link
  CHECK ((kind IN ('reversal','refund_reversal')) = (reverses_id IS NOT NULL));

-- A refund reversal links to a refund with the same currency and amount; the
-- existing trigger keeps a payment reversal linked to a payment. The unique
-- index on reverses_id already allows one reversal per row.
CREATE FUNCTION twe.validate_travel_plan_refund_reversal()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM twe.travel_plan_payments p
    WHERE p.organisation_id = NEW.organisation_id AND p.plan_id = NEW.plan_id
      AND p.id = NEW.reverses_id AND p.kind = 'refund' AND p.currency = NEW.currency
      AND p.amount_minor = NEW.amount_minor
  ) THEN
    RAISE EXCEPTION 'Refund reversal must match an original refund';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER validate_travel_plan_refund_reversal
  BEFORE INSERT ON twe.travel_plan_payments
  FOR EACH ROW WHEN (NEW.kind = 'refund_reversal')
  EXECUTE FUNCTION twe.validate_travel_plan_refund_reversal();
