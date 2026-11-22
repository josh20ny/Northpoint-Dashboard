CREATE TABLE "scorecard_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_version_id" uuid NOT NULL,
	"service_date" date NOT NULL,
	"audience_group" text NOT NULL,
	"response_count" integer NOT NULL,
	"answers" jsonb NOT NULL,
	"source_name" text NOT NULL,
	"source_hash" text NOT NULL,
	"source_refs" text[] NOT NULL,
	"submitted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scorecard_history_audience_group" CHECK ("scorecard_history"."audience_group" IN ('online','first_service','second_service','guest_services_or_production_volunteer')),
	CONSTRAINT "scorecard_history_response_count_positive" CHECK ("scorecard_history"."response_count" > 0),
	CONSTRAINT "scorecard_history_sunday" CHECK (EXTRACT(DOW FROM "scorecard_history"."service_date") = 0),
	CONSTRAINT "scorecard_history_source_hash" CHECK ("scorecard_history"."source_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "scorecard_history_source_rows" CHECK (cardinality("scorecard_history"."source_refs") > 0 AND array_position("scorecard_history"."source_refs", NULL) IS NULL)
);
--> statement-breakpoint
ALTER TABLE "scorecard_history" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scorecard_history" ADD CONSTRAINT "scorecard_history_template_version_id_scorecard_template_versions_id_fk" FOREIGN KEY ("template_version_id") REFERENCES "public"."scorecard_template_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scorecard_history" ADD CONSTRAINT "scorecard_history_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_history_source_group_unique" ON "scorecard_history" USING btree ("template_version_id","service_date","audience_group","source_hash");--> statement-breakpoint
CREATE INDEX "scorecard_history_date_group_idx" ON "scorecard_history" USING btree ("template_version_id","service_date","audience_group");--> statement-breakpoint
CREATE POLICY "scorecard_history_admin_access" ON "scorecard_history" AS PERMISSIVE FOR ALL TO public USING (current_setting('np.role',true)='admin') WITH CHECK (current_setting('np.role',true)='admin');