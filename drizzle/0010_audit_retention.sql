ALTER TABLE "workspace_settings"
ADD COLUMN "audit_retention_days" integer NOT NULL DEFAULT 15;
