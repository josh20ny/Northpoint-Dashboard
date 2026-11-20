ALTER TABLE "scorecard_responses" DROP CONSTRAINT "scorecard_response_source_provenance";--> statement-breakpoint
ALTER TABLE "scorecard_template_versions" DROP CONSTRAINT "scorecard_template_publication_fields";--> statement-breakpoint
ALTER TABLE "scorecard_responses" ADD CONSTRAINT "scorecard_response_source_provenance" CHECK (("scorecard_responses"."source_kind"='manual' AND "scorecard_responses"."response_count"=1 AND "scorecard_responses"."source_name" IS NULL AND "scorecard_responses"."source_hash" IS NULL)
        OR ("scorecard_responses"."source_kind"='sheet' AND "scorecard_responses"."source_name" IS NOT NULL AND "scorecard_responses"."source_hash" ~ '^[a-f0-9]{64}$'));--> statement-breakpoint
ALTER TABLE "scorecard_template_versions" ADD CONSTRAINT "scorecard_template_publication_fields" CHECK (("scorecard_template_versions"."status"='draft' AND "scorecard_template_versions"."effective_from" IS NULL AND "scorecard_template_versions"."published_by" IS NULL AND "scorecard_template_versions"."published_at" IS NULL AND "scorecard_template_versions"."publish_note" IS NULL)
        OR ("scorecard_template_versions"."status"='published' AND "scorecard_template_versions"."effective_from" IS NOT NULL AND "scorecard_template_versions"."published_by" IS NOT NULL AND "scorecard_template_versions"."published_at" IS NOT NULL AND "scorecard_template_versions"."publish_note" IS NOT NULL AND length("scorecard_template_versions"."publish_note") >= 3));
ALTER TABLE public.scorecard_templates FORCE ROW LEVEL SECURITY;
ALTER TABLE public.scorecard_template_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.scorecard_responses FORCE ROW LEVEL SECURITY;
CREATE FUNCTION public.np_scorecard_version_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.status='published' THEN
      RAISE EXCEPTION 'Published scorecard versions are immutable';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status='published' THEN
    RAISE EXCEPTION 'Published scorecard versions are immutable';
  END IF;
  IF NEW.id<>OLD.id OR NEW.template_id<>OLD.template_id OR NEW.version<>OLD.version
    OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at THEN
    RAISE EXCEPTION 'Scorecard version identity is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scorecard_version_guard
  BEFORE UPDATE OR DELETE ON public.scorecard_template_versions
  FOR EACH ROW EXECUTE FUNCTION public.np_scorecard_version_guard();
CREATE FUNCTION public.np_scorecard_no_truncate() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  RAISE EXCEPTION 'Scorecard history is append-only';
END $$;
CREATE TRIGGER scorecard_responses_immutable
  BEFORE UPDATE OR DELETE ON public.scorecard_responses
  FOR EACH ROW EXECUTE FUNCTION public.np_scorecard_no_truncate();
CREATE TRIGGER scorecard_responses_no_truncate
  BEFORE TRUNCATE ON public.scorecard_responses
  FOR EACH STATEMENT EXECUTE FUNCTION public.np_scorecard_no_truncate();
CREATE TRIGGER scorecard_versions_no_truncate
  BEFORE TRUNCATE ON public.scorecard_template_versions
  FOR EACH STATEMENT EXECUTE FUNCTION public.np_scorecard_no_truncate();
CREATE FUNCTION public.np_scorecard_response_mode_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE
  expected_mode text;
BEGIN
  SELECT definition->>'evidenceMode' INTO expected_mode
    FROM public.scorecard_template_versions WHERE id=NEW.template_version_id;
  IF expected_mode IS NULL OR expected_mode<>NEW.source_kind THEN
    RAISE EXCEPTION 'Scorecard response source does not match its version evidence mode';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER scorecard_response_mode_guard
  BEFORE INSERT ON public.scorecard_responses
  FOR EACH ROW EXECUTE FUNCTION public.np_scorecard_response_mode_guard();