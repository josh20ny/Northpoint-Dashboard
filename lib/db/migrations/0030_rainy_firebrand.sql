CREATE TABLE "scorecard_history_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"history_id" uuid NOT NULL,
	"source_ref" text NOT NULL,
	"submitted_at_local" text NOT NULL,
	"answers" jsonb NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scorecard_history_responses_source_ref" CHECK ("scorecard_history_responses"."source_ref" ~ '^row:[1-9][0-9]{0,5}$'),
	CONSTRAINT "scorecard_history_responses_timestamp_local" CHECK ("scorecard_history_responses"."submitted_at_local" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'),
	CONSTRAINT "scorecard_history_responses_answers_array" CHECK (jsonb_typeof("scorecard_history_responses"."answers")='array'),
	CONSTRAINT "scorecard_history_responses_comment_length" CHECK ("scorecard_history_responses"."comment" IS NULL OR length("scorecard_history_responses"."comment") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "scorecard_history_responses" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "scorecard_history_responses" ADD CONSTRAINT "scorecard_history_responses_history_id_scorecard_history_id_fk" FOREIGN KEY ("history_id") REFERENCES "public"."scorecard_history"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_history_responses_source_unique" ON "scorecard_history_responses" USING btree ("history_id","source_ref");--> statement-breakpoint
CREATE POLICY "scorecard_history_responses_admin_access" ON "scorecard_history_responses" AS PERMISSIVE FOR ALL TO public USING (current_setting('np.role',true)='admin') WITH CHECK (current_setting('np.role',true)='admin');