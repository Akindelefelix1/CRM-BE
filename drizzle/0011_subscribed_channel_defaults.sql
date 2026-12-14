ALTER TABLE "contacts" ALTER COLUMN "email_consent" SET DEFAULT 'Subscribed';--> statement-breakpoint
ALTER TABLE "contacts" ALTER COLUMN "sms_consent" SET DEFAULT 'Subscribed';--> statement-breakpoint
ALTER TABLE "contacts" ALTER COLUMN "whatsapp_consent" SET DEFAULT 'Subscribed';
--> statement-breakpoint
UPDATE "contacts"
SET "email_consent" = 'Subscribed',
    "sms_consent" = 'Subscribed',
    "whatsapp_consent" = 'Subscribed';
