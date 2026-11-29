CREATE TABLE "legacy_copy_rows" (
	"entity" text NOT NULL,
	"legacy_id" text NOT NULL,
	"target_id" text NOT NULL,
	"source_updated_at" timestamp (3) with time zone NOT NULL,
	"copied_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "legacy_copy_rows_entity_legacy_id_pk" PRIMARY KEY("entity","legacy_id")
);
