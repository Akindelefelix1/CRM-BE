CREATE TABLE "workspace_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" text NOT NULL,
	"invited_email" text NOT NULL,
	"role" text NOT NULL,
	"permissions" text DEFAULT '[]' NOT NULL,
	"token_hash" text NOT NULL,
	"inviter_user_id" text NOT NULL,
	"status" text DEFAULT 'Pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_invitations_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "workspace_members" (
	"user_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"email" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"permissions" text DEFAULT '[]' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_members_user_id_workspace_id_pk" PRIMARY KEY("user_id","workspace_id")
);
--> statement-breakpoint
CREATE TABLE "workspace_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_owner_id_unique" UNIQUE("owner_id")
);
--> statement-breakpoint
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_preferences" ADD CONSTRAINT "workspace_preferences_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_invitations_workspace_idx" ON "workspace_invitations" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "workspace_members_workspace_idx" ON "workspace_members" USING btree ("workspace_id");
--> statement-breakpoint
DO $$
DECLARE
  legacy_owner text;
  legacy_email text;
  legacy_name text;
  legacy_workspace_name text;
BEGIN
  FOR legacy_owner IN
    SELECT DISTINCT owner_id FROM (
      SELECT owner_id FROM "contacts"
      UNION SELECT owner_id FROM "contact_categories"
      UNION SELECT owner_id FROM "audiences"
      UNION SELECT owner_id FROM "campaigns"
      UNION SELECT owner_id FROM "templates"
      UNION SELECT owner_id FROM "stored_files"
      UNION SELECT owner_id FROM "workspace_settings"
    ) AS existing_owners
  LOOP
    SELECT organization_name INTO legacy_workspace_name FROM "workspace_settings"
      WHERE owner_id = legacy_owner LIMIT 1;
    SELECT actor_email, actor_name INTO legacy_email, legacy_name FROM "audit_events"
      WHERE actor_id = legacy_owner ORDER BY created_at DESC LIMIT 1;

    INSERT INTO "workspaces" (id, owner_id, name)
      VALUES (legacy_owner, legacy_owner, COALESCE(legacy_workspace_name, legacy_name, 'My Workspace'))
      ON CONFLICT (id) DO NOTHING;
    INSERT INTO "workspace_members" (user_id, workspace_id, email, name, role, permissions, is_default)
      VALUES (legacy_owner, legacy_owner, COALESCE(legacy_email, ''), COALESCE(legacy_name, ''), 'super_admin', '[]', true)
      ON CONFLICT (user_id, workspace_id) DO NOTHING;
  END LOOP;
END $$;
