-- Indexul unic pe (id, product_id) trebuie să existe înaintea cheilor din stoc care îl folosesc.
CREATE UNIQUE INDEX "product_lengths_id_product_unique" ON "product_lengths" USING btree ("id","product_id");--> statement-breakpoint
CREATE TABLE "stock_minimums" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_minimums_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"product_id" integer NOT NULL,
	"product_length_id" integer,
	"min_quantity" numeric(12, 3) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_by_id" text,
	CONSTRAINT "stock_minimums_min_quantity_check" CHECK (min_quantity > 0)
);
--> statement-breakpoint
CREATE TABLE "stock_movements" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_movements_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"product_id" integer NOT NULL,
	"product_length_id" integer,
	"kind" text NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"counted_quantity" numeric(12, 3),
	"reverses_id" integer,
	"request_id" integer,
	"supplier_id" integer,
	"reference" text,
	"note" text,
	"created_by_id" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movements_kind_quantity_check" CHECK ((kind = 'intrare' AND quantity > 0)
        OR (kind = 'iesire' AND quantity < 0)
        OR (kind = 'inventar' AND counted_quantity IS NOT NULL)
        OR (kind = 'anulare' AND quantity <> 0)),
	CONSTRAINT "stock_movements_reverses_check" CHECK ((kind = 'anulare') = (reverses_id IS NOT NULL)),
	CONSTRAINT "stock_movements_counted_check" CHECK (counted_quantity IS NULL OR (kind = 'inventar' AND counted_quantity >= 0))
);
--> statement-breakpoint
CREATE TABLE "vehicle_documents" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "vehicle_documents_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"vehicle_id" integer NOT NULL,
	"kind" text NOT NULL,
	"label" text,
	"label_key" text,
	"closed_at" timestamp (3) with time zone,
	"valid_from" date,
	"valid_until" date NOT NULL,
	"reference" text,
	"provider" text,
	"cost_bani" integer,
	"note" text,
	"created_by_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicle_documents_label_check" CHECK ((kind = 'altul') = (label IS NOT NULL)),
	CONSTRAINT "vehicle_documents_label_key_check" CHECK ((label IS NULL) = (label_key IS NULL)),
	CONSTRAINT "vehicle_documents_dates_check" CHECK (valid_from IS NULL OR valid_from <= valid_until),
	CONSTRAINT "vehicle_documents_cost_bani_check" CHECK (cost_bani >= 0)
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "vehicles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"plate" text,
	"plate_key" text,
	"name" text,
	"kind" text DEFAULT 'camion' NOT NULL,
	"brand" text,
	"model" text,
	"year" integer,
	"vin" text,
	"km" integer,
	"km_updated_at" timestamp (3) with time zone,
	"note" text,
	"archived_at" timestamp (3) with time zone,
	"search_text" text DEFAULT '' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "vehicles_plate_or_name_check" CHECK (plate IS NOT NULL OR name IS NOT NULL),
	CONSTRAINT "vehicles_plate_key_check" CHECK ((plate IS NULL) = (plate_key IS NULL)),
	CONSTRAINT "vehicles_year_check" CHECK (year BETWEEN 1950 AND 2100),
	CONSTRAINT "vehicles_km_check" CHECK (km >= 0)
);
--> statement-breakpoint
ALTER TABLE "product_lengths" ADD COLUMN "archived_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "quote_request_items" ADD COLUMN "list_unit_price_bani" integer;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "company_cif" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "company_reg_com" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "company_registered_address" text;--> statement-breakpoint
ALTER TABLE "stock_minimums" ADD CONSTRAINT "stock_minimums_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_minimums" ADD CONSTRAINT "stock_minimums_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_minimums" ADD CONSTRAINT "stock_minimums_product_length_fk" FOREIGN KEY ("product_length_id","product_id") REFERENCES "public"."product_lengths"("id","product_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reverses_id_stock_movements_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."stock_movements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_request_id_quote_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."quote_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_length_fk" FOREIGN KEY ("product_length_id","product_id") REFERENCES "public"."product_lengths"("id","product_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_documents" ADD CONSTRAINT "vehicle_documents_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_documents" ADD CONSTRAINT "vehicle_documents_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_minimums_product_length_unique" ON "stock_minimums" USING btree ("product_id",coalesce(product_length_id, 0));--> statement-breakpoint
CREATE INDEX "stock_minimums_updated_by_id_idx" ON "stock_minimums" USING btree ("updated_by_id");--> statement-breakpoint
CREATE INDEX "stock_movements_product_length_idx" ON "stock_movements" USING btree ("product_id","product_length_id","id");--> statement-breakpoint
CREATE INDEX "stock_movements_product_id_idx" ON "stock_movements" USING btree ("product_id","id");--> statement-breakpoint
CREATE INDEX "stock_movements_created_at_idx" ON "stock_movements" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "stock_movements_request_id_idx" ON "stock_movements" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "stock_movements_supplier_id_idx" ON "stock_movements" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "stock_movements_created_by_id_idx" ON "stock_movements" USING btree ("created_by_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_reverses_id_unique" ON "stock_movements" USING btree ("reverses_id");--> statement-breakpoint
CREATE INDEX "vehicle_documents_vehicle_kind_idx" ON "vehicle_documents" USING btree ("vehicle_id","kind","label_key","valid_until");--> statement-breakpoint
CREATE INDEX "vehicle_documents_valid_until_idx" ON "vehicle_documents" USING btree ("valid_until");--> statement-breakpoint
CREATE INDEX "vehicle_documents_created_by_id_idx" ON "vehicle_documents" USING btree ("created_by_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_plate_key_unique" ON "vehicles" USING btree ("plate_key") WHERE archived_at IS NULL;--> statement-breakpoint
ALTER TABLE "quote_request_items" ADD CONSTRAINT "quote_request_items_list_unit_price_bani_check" CHECK (list_unit_price_bani >= 0);