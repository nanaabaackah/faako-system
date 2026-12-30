-- Planning fees are independent of the itinerary's estimated trip budget.
-- Terms revisions and confirmed payments are retained as business evidence.
CREATE TABLE twe.travel_plan_fee_terms (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fee_minor BIGINT NOT NULL CHECK (fee_minor BETWEEN 0 AND 1000000000000),
  deposit_minor BIGINT NOT NULL CHECK (deposit_minor BETWEEN 0 AND fee_minor),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id,plan_id,version),
  UNIQUE (organisation_id,plan_id,id,currency),
  FOREIGN KEY (organisation_id,plan_id) REFERENCES twe.travel_plans(organisation_id,id),
  FOREIGN KEY (organisation_id,created_by) REFERENCES twe.staff_users(organisation_id,id)
);

CREATE TABLE twe.travel_plan_payments (
  id UUID PRIMARY KEY,
  organisation_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  terms_id UUID NOT NULL,
  currency TEXT NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  kind TEXT NOT NULL CHECK (kind IN ('payment','reversal')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor BETWEEN 1 AND 1000000000000),
  reverses_id UUID,
  payment_reference TEXT CHECK (payment_reference IS NULL OR length(payment_reference) BETWEEN 1 AND 160),
  received_date DATE NOT NULL,
  note TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 500),
  recorded_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organisation_id,plan_id,id,currency,amount_minor),
  FOREIGN KEY (organisation_id,plan_id,terms_id,currency)
    REFERENCES twe.travel_plan_fee_terms(organisation_id,plan_id,id,currency),
  FOREIGN KEY (organisation_id,plan_id,reverses_id,currency,amount_minor)
    REFERENCES twe.travel_plan_payments(organisation_id,plan_id,id,currency,amount_minor),
  FOREIGN KEY (organisation_id,recorded_by) REFERENCES twe.staff_users(organisation_id,id),
  CHECK ((kind='reversal') = (reverses_id IS NOT NULL)),
  CHECK (reverses_id IS NULL OR (reverses_id<>id AND note IS NOT NULL))
);
CREATE UNIQUE INDEX travel_plan_payments_single_reversal_idx
  ON twe.travel_plan_payments (organisation_id,plan_id,reverses_id)
  WHERE reverses_id IS NOT NULL;
CREATE INDEX travel_plan_payments_history_idx
  ON twe.travel_plan_payments (organisation_id,plan_id,created_at DESC,id);

-- Keep a reversal linked to the original payment, never another reversal.
CREATE FUNCTION twe.validate_travel_plan_payment_reversal()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.kind='reversal' AND NOT EXISTS (
    SELECT 1 FROM twe.travel_plan_payments p
    WHERE p.organisation_id=NEW.organisation_id AND p.plan_id=NEW.plan_id
      AND p.id=NEW.reverses_id AND p.kind='payment' AND p.currency=NEW.currency
      AND p.amount_minor=NEW.amount_minor
  ) THEN
    RAISE EXCEPTION 'Reversal must match an original payment';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER validate_travel_plan_payment_reversal
  BEFORE INSERT ON twe.travel_plan_payments
  FOR EACH ROW EXECUTE FUNCTION twe.validate_travel_plan_payment_reversal();
CREATE TRIGGER immutable_travel_plan_fee_terms BEFORE UPDATE OR DELETE ON twe.travel_plan_fee_terms
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
CREATE TRIGGER immutable_travel_plan_payments BEFORE UPDATE OR DELETE ON twe.travel_plan_payments
  FOR EACH ROW EXECUTE FUNCTION twe.reject_history_mutation();
