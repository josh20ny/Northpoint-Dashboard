CREATE TABLE "metric_health_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rule_key" uuid NOT NULL,
	"version" integer NOT NULL,
	"ministry" text NOT NULL,
	"measure" text NOT NULL,
	"scope" text NOT NULL,
	"direction" text NOT NULL,
	"reference_mode" text NOT NULL,
	"target_value" real,
	"green_threshold" real NOT NULL,
	"yellow_threshold" real NOT NULL,
	"minimum_evidence" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"effective_from" date,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"publish_note" text,
	CONSTRAINT "metric_health_rule_version_positive" CHECK ("metric_health_rules"."version" > 0),
	CONSTRAINT "metric_health_rule_direction" CHECK ("metric_health_rules"."direction" IN ('higher','lower','target')),
	CONSTRAINT "metric_health_rule_reference" CHECK ("metric_health_rules"."reference_mode" IN ('previous_week','target') AND
        (("metric_health_rules"."reference_mode"='target' AND "metric_health_rules"."target_value" IS NOT NULL) OR
         ("metric_health_rules"."reference_mode"='previous_week' AND "metric_health_rules"."target_value" IS NULL))),
	CONSTRAINT "metric_health_rule_thresholds" CHECK (("metric_health_rules"."direction"='higher' AND "metric_health_rules"."green_threshold" >= "metric_health_rules"."yellow_threshold") OR
        ("metric_health_rules"."direction"='lower' AND "metric_health_rules"."green_threshold" <= "metric_health_rules"."yellow_threshold") OR
        ("metric_health_rules"."direction"='target' AND "metric_health_rules"."green_threshold" <= "metric_health_rules"."yellow_threshold")),
	CONSTRAINT "metric_health_rule_minimum_evidence" CHECK ("metric_health_rules"."minimum_evidence" >= 0),
	CONSTRAINT "metric_health_rule_status" CHECK ("metric_health_rules"."status" IN ('draft','published')),
	CONSTRAINT "metric_health_rule_publication_fields" CHECK (("metric_health_rules"."status"='draft' AND "metric_health_rules"."effective_from" IS NULL AND "metric_health_rules"."published_by" IS NULL AND
            "metric_health_rules"."published_at" IS NULL AND "metric_health_rules"."publish_note" IS NULL)
        OR ("metric_health_rules"."status"='published' AND "metric_health_rules"."effective_from" IS NOT NULL AND
            "metric_health_rules"."published_by" IS NOT NULL AND "metric_health_rules"."published_at" IS NOT NULL AND
            "metric_health_rules"."publish_note" IS NOT NULL AND length("metric_health_rules"."publish_note") >= 3))
);
--> statement-breakpoint
ALTER TABLE "metric_health_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "metric_health_rules" ADD CONSTRAINT "metric_health_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_health_rules" ADD CONSTRAINT "metric_health_rules_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "metric_health_rule_version_unique" ON "metric_health_rules" USING btree ("rule_key","version");--> statement-breakpoint
CREATE UNIQUE INDEX "metric_health_rule_single_draft" ON "metric_health_rules" USING btree ("rule_key") WHERE "metric_health_rules"."status"='draft';--> statement-breakpoint
CREATE UNIQUE INDEX "metric_health_rule_effective_date" ON "metric_health_rules" USING btree ("rule_key","effective_from") WHERE "metric_health_rules"."status"='published';--> statement-breakpoint
CREATE INDEX "metric_health_rule_lookup" ON "metric_health_rules" USING btree ("ministry","measure","scope","effective_from");--> statement-breakpoint
CREATE POLICY "metric_health_rule_read" ON "metric_health_rules" AS PERMISSIVE FOR SELECT TO public USING (current_setting('np.role',true)='admin' OR
          (current_setting('np.role',true) IN ('staff','leadership') AND "metric_health_rules"."status"='published'));--> statement-breakpoint
CREATE POLICY "metric_health_rule_admin_write" ON "metric_health_rules" AS PERMISSIVE FOR ALL TO public USING (current_setting('np.role',true)='admin') WITH CHECK (current_setting('np.role',true)='admin');--> statement-breakpoint
ALTER TABLE public.metric_health_rules FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE FUNCTION public.np_metric_health_rule_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.status='published' THEN
      RAISE EXCEPTION 'Published metric health rules are immutable';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status='published' THEN
    RAISE EXCEPTION 'Published metric health rules are immutable';
  END IF;
  IF NEW.id<>OLD.id OR NEW.rule_key<>OLD.rule_key OR NEW.version<>OLD.version
    OR NEW.ministry<>OLD.ministry OR NEW.measure<>OLD.measure OR NEW.scope<>OLD.scope
    OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at THEN
    RAISE EXCEPTION 'Metric health rule identity is immutable';
  END IF;
  IF NEW.status='published' AND (
    NEW.direction<>OLD.direction OR NEW.reference_mode<>OLD.reference_mode
    OR NEW.target_value IS DISTINCT FROM OLD.target_value
    OR NEW.green_threshold<>OLD.green_threshold
    OR NEW.yellow_threshold<>OLD.yellow_threshold
    OR NEW.minimum_evidence<>OLD.minimum_evidence
  ) THEN
    RAISE EXCEPTION 'Publish the saved metric health rule without changing its configuration';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER metric_health_rule_guard
  BEFORE UPDATE OR DELETE ON public.metric_health_rules
  FOR EACH ROW EXECUTE FUNCTION public.np_metric_health_rule_guard();--> statement-breakpoint
CREATE FUNCTION public.np_metric_health_rule_no_truncate() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  RAISE EXCEPTION 'Metric health rule history is append-only';
END $$;--> statement-breakpoint
CREATE TRIGGER metric_health_rules_no_truncate
  BEFORE TRUNCATE ON public.metric_health_rules
  FOR EACH STATEMENT EXECUTE FUNCTION public.np_metric_health_rule_no_truncate();