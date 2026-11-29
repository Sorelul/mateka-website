ALTER TABLE "suppliers" ADD COLUMN "name_key" text NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_name_key_unique" ON "suppliers" USING btree ("name_key");