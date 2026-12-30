-- Overpayments are recorded in full so the ledger matches the MoMo or bank
-- statement. Credit paid back to the client is its own immutable 'refund' row.
-- Existing rows are unchanged and stay valid; the previous release never writes
-- a refund and already subtracts any non-payment row from the paid total.
ALTER TABLE twe.travel_plan_payments
  DROP CONSTRAINT travel_plan_payments_kind_check,
  ADD CONSTRAINT travel_plan_payments_kind_check CHECK (kind IN ('payment','reversal','refund'));

-- A refund always records how it was paid back (reference) and why (note).
ALTER TABLE twe.travel_plan_payments ADD CONSTRAINT travel_plan_payment_refund_details
  CHECK (kind <> 'refund' OR (payment_reference IS NOT NULL AND note IS NOT NULL));

-- References compare without case, spaces or punctuation, so "MP 123-45" and
-- "mp12345" are the same transfer. Empty after cleaning means no reference.
CREATE FUNCTION twe.payment_reference_key(reference TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT NULLIF(pg_catalog.upper(pg_catalog.regexp_replace(reference, '[^[:alnum:]]', '', 'g')), '')
$$;
CREATE INDEX travel_plan_payments_reference_key_idx
  ON twe.travel_plan_payments (organisation_id, twe.payment_reference_key(payment_reference))
  WHERE kind = 'payment' AND payment_reference IS NOT NULL;

-- One live payment per reference in an organisation, across all plans, so a
-- transfer entered twice cannot show as an overpayment. A reversed payment
-- frees its reference so the corrected entry can use it. A trigger rather than
-- a unique index, because existing rows are never rechecked and the migration
-- cannot fail on them. The advisory lock serialises inserts of the same
-- reference on different plans, which hold different plan row locks.
CREATE FUNCTION twe.guard_travel_plan_payment_reference()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  reference_key TEXT := twe.payment_reference_key(NEW.payment_reference);
BEGIN
  IF reference_key IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('twe-payment-reference:' || NEW.organisation_id::text || ':' || reference_key, 0));
  IF EXISTS (
    SELECT 1 FROM twe.travel_plan_payments p
    WHERE p.organisation_id = NEW.organisation_id AND p.kind = 'payment'
      AND twe.payment_reference_key(p.payment_reference) = reference_key
      AND NOT EXISTS (
        SELECT 1 FROM twe.travel_plan_payments r
        WHERE r.organisation_id = p.organisation_id AND r.plan_id = p.plan_id AND r.reverses_id = p.id)
  ) THEN
    RAISE EXCEPTION 'Payment reference already recorded'
      USING ERRCODE = 'unique_violation', CONSTRAINT = 'travel_plan_payments_reference_guard';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_travel_plan_payment_reference
  BEFORE INSERT ON twe.travel_plan_payments
  FOR EACH ROW WHEN (NEW.kind = 'payment' AND NEW.payment_reference IS NOT NULL)
  EXECUTE FUNCTION twe.guard_travel_plan_payment_reference();
