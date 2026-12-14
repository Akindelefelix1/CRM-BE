ALTER TABLE "audiences" DROP CONSTRAINT "audiences_name_unique";--> statement-breakpoint
ALTER TABLE "campaigns" DROP CONSTRAINT "campaigns_name_unique";--> statement-breakpoint
ALTER TABLE "contact_categories" DROP CONSTRAINT "contact_categories_name_unique";--> statement-breakpoint
ALTER TABLE "contacts" DROP CONSTRAINT "contacts_email_unique";--> statement-breakpoint
ALTER TABLE "templates" DROP CONSTRAINT "templates_name_unique";--> statement-breakpoint
ALTER TABLE "audiences" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "contact_categories" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "stored_files" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "templates" ADD COLUMN "owner_id" text;--> statement-breakpoint
DO $$
DECLARE legacy_owner text;
BEGIN
  SELECT owner_id INTO legacy_owner
  FROM workspace_settings
  ORDER BY created_at ASC
  LIMIT 1;

  IF legacy_owner IS NULL THEN
    SELECT actor_id INTO legacy_owner
    FROM audit_events
    GROUP BY actor_id
    ORDER BY count(*) DESC
    LIMIT 1;
  END IF;

  legacy_owner := COALESCE(legacy_owner, 'legacy');
  UPDATE "audiences" SET "owner_id" = legacy_owner;
  UPDATE "campaigns" SET "owner_id" = legacy_owner;
  UPDATE "contact_categories" SET "owner_id" = legacy_owner;
  UPDATE "contacts" SET "owner_id" = legacy_owner;
  UPDATE "stored_files" SET "owner_id" = legacy_owner;
  UPDATE "templates" SET "owner_id" = legacy_owner;
END $$;--> statement-breakpoint
ALTER TABLE "audiences" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "contact_categories" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "stored_files" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "templates" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "audiences_owner_name_unique" ON "audiences" USING btree ("owner_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "campaigns_owner_name_unique" ON "campaigns" USING btree ("owner_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "contact_categories_owner_name_unique" ON "contact_categories" USING btree ("owner_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_owner_email_unique" ON "contacts" USING btree ("owner_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "templates_owner_name_unique" ON "templates" USING btree ("owner_id","name");
