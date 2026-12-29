ALTER TABLE "jobs" DROP CONSTRAINT "jobs_status";--> statement-breakpoint
UPDATE "jobs" SET "status" = 'canceled' WHERE "status" = 'cancelled';--> statement-breakpoint
DROP INDEX "jobs_status_created_at_index";--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "preset" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "batch_id" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "phase" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "queued_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "seq" bigint NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "jobs_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "result_width" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "result_height" integer;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "result_size_bytes" bigint;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "attempt" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "jobs_status_queued_at_seq_index" ON "jobs" USING btree ("status","queued_at","seq");--> statement-breakpoint
CREATE INDEX "jobs_batch_id_index" ON "jobs" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "jobs_photo_id_index" ON "jobs" USING btree ("photo_id");--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_status" CHECK ("jobs"."status" in ('queued', 'running', 'done', 'failed', 'canceled'));