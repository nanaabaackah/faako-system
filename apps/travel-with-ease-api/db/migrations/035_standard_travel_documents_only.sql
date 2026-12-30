-- Prevent new sensitive travel-document records. Historical rows can
-- still be quarantined or deleted under an authorised cleanup procedure.
CREATE FUNCTION twe.reject_sensitive_travel_document() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.classification <> 'standard' THEN
    RAISE EXCEPTION 'Only standard travel booking attachments are permitted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER standard_travel_documents_only
  BEFORE INSERT OR UPDATE OF classification ON twe.travel_documents
  FOR EACH ROW EXECUTE FUNCTION twe.reject_sensitive_travel_document();
