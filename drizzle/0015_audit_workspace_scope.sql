ALTER TABLE "audit_events" ADD COLUMN "owner_id" text;--> statement-breakpoint
UPDATE "audit_events" SET "owner_id" = COALESCE(
  (SELECT owner_id FROM "workspace_settings" ORDER BY created_at ASC LIMIT 1),
  (SELECT owner_id FROM "workspaces" ORDER BY created_at ASC LIMIT 1),
  (SELECT actor_id FROM "audit_events" GROUP BY actor_id ORDER BY count(*) DESC LIMIT 1)
);--> statement-breakpoint
ALTER TABLE "audit_events" ALTER COLUMN "owner_id" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "audit_events_owner_created_idx" ON "audit_events" USING btree ("owner_id","created_at");
