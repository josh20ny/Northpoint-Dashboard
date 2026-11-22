ALTER TABLE "scorecard_history" DROP CONSTRAINT "scorecard_history_source_rows";--> statement-breakpoint
DROP INDEX "scorecard_history_source_group_unique";--> statement-breakpoint
DROP INDEX "scorecard_history_date_group_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "scorecard_history_service_group_unique" ON "scorecard_history" USING btree ("template_version_id","service_date","audience_group");--> statement-breakpoint
ALTER TABLE "scorecard_history" ADD CONSTRAINT "scorecard_history_source_rows" CHECK (cardinality("scorecard_history"."source_refs") = "scorecard_history"."response_count" AND array_position("scorecard_history"."source_refs", NULL) IS NULL);