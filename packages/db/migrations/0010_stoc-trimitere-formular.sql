ALTER TABLE "stock_movements" ADD COLUMN "submission_id" text;--> statement-breakpoint
CREATE INDEX "stock_movements_submission_id_idx" ON "stock_movements" USING btree ("submission_id");