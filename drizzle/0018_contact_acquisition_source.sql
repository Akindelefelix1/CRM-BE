ALTER TABLE "contacts" ADD COLUMN "acquisition_source" text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "acquisition_detail" text;