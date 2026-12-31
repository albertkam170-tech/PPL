-- Rules that Prisma's schema language cannot express.

-- 1. Append-only history ------------------------------------------------------
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER ppl_approvals_append_only BEFORE UPDATE OR DELETE ON ppl_approvals
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER ppl_revisions_append_only BEFORE UPDATE OR DELETE ON ppl_revisions
  FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- 2. Documents of an approved PPL are immutable -------------------------------
CREATE FUNCTION protect_locked_attachment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Attachment % is locked by approval', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ppl_attachments_locked BEFORE UPDATE OR DELETE ON ppl_attachments
  FOR EACH ROW EXECUTE FUNCTION protect_locked_attachment();

CREATE FUNCTION protect_locked_file() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ppl_attachments a WHERE a.file_id = OLD.id AND a.locked_at IS NOT NULL)
     AND (NEW.bucket, NEW.object_key, NEW.sha256, NEW.size_bytes, NEW.original_filename, NEW.mime_type, NEW.status)
         IS DISTINCT FROM
         (OLD.bucket, OLD.object_key, OLD.sha256, OLD.size_bytes, OLD.original_filename, OLD.mime_type, OLD.status) THEN
    RAISE EXCEPTION 'File % belongs to a locked attachment', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER file_objects_locked BEFORE UPDATE ON file_objects
  FOR EACH ROW EXECUTE FUNCTION protect_locked_file();

-- 3. The content of a PPL changes only while the requester holds it -----------
CREATE FUNCTION protect_ppl_details() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s "PplStatus";
BEGIN
  SELECT status INTO s FROM ppl_headers WHERE id = COALESCE(NEW.ppl_id, OLD.ppl_id);
  IF s IS NOT NULL AND s NOT IN ('DRAFT', 'REVISION_REQUIRED') THEN
    RAISE EXCEPTION 'PPL lines cannot change while the status is %', s USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ppl_details_locked BEFORE INSERT OR UPDATE OR DELETE ON ppl_details
  FOR EACH ROW EXECUTE FUNCTION protect_ppl_details();

CREATE FUNCTION protect_ppl_header() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status NOT IN ('DRAFT', 'REVISION_REQUIRED')
     AND (NEW.ppl_number, NEW.ppl_type_id, NEW.template_id, NEW.title, NEW.city_id, NEW.requester_id, NEW.background,
          NEW.purpose, NEW.notes, NEW.period_start, NEW.period_end, NEW.tax_object_id, NEW.previous_ppl_id,
          NEW.header_data, NEW.vat_rate, NEW.amount, NEW.vat_amount, NEW.total_amount, NEW.target_sales)
         IS DISTINCT FROM
         (OLD.ppl_number, OLD.ppl_type_id, OLD.template_id, OLD.title, OLD.city_id, OLD.requester_id, OLD.background,
          OLD.purpose, OLD.notes, OLD.period_start, OLD.period_end, OLD.tax_object_id, OLD.previous_ppl_id,
          OLD.header_data, OLD.vat_rate, OLD.amount, OLD.vat_amount, OLD.total_amount, OLD.target_sales) THEN
    RAISE EXCEPTION 'PPL % cannot change while the status is %', OLD.ppl_number, OLD.status USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ppl_headers_locked BEFORE UPDATE ON ppl_headers
  FOR EACH ROW EXECUTE FUNCTION protect_ppl_header();

-- 4. Value checks --------------------------------------------------------------
ALTER TABLE ppl_headers
  ADD CONSTRAINT ppl_headers_period_check CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start),
  ADD CONSTRAINT ppl_headers_vat_check CHECK (vat_rate >= 0 AND vat_rate <= 1),
  ADD CONSTRAINT ppl_headers_renewal_check CHECK (previous_ppl_id IS NULL OR previous_ppl_id <> id);
ALTER TABLE ppl_budgets
  ADD CONSTRAINT ppl_budgets_actual_check CHECK (actual_amount IS NULL OR actual_amount >= 0);
ALTER TABLE file_objects
  ADD CONSTRAINT file_objects_size_check CHECK (size_bytes > 0),
  ADD CONSTRAINT file_objects_sha_check CHECK (sha256 ~ '^[a-f0-9]{64}$');
ALTER TABLE ppl_workflow_steps
  ADD CONSTRAINT ppl_workflow_steps_user_check CHECK (approver_source <> 'USER' OR user_id IS NOT NULL);
ALTER TABLE ppl_number_sequences
  ADD CONSTRAINT ppl_number_sequences_value_check CHECK (last_value >= 0);
