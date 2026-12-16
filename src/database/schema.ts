import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const consentStatus = pgEnum('consent_status', [
  'Subscribed',
  'Unsubscribed',
  'Pending',
]);

export const contacts = pgTable(
  'contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: text('owner_id').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull().default(''),
    email: text('email').notNull(),
    alternateEmails: text('alternate_emails').array().notNull().default([]),
    phone: text('phone'),
    organization: text('organization'),
    category: text('category').notNull().default('Uncategorized'),
    location: text('location'),
    interests: text('interests').array().notNull().default([]),
    tags: text('tags').array().notNull().default([]),
    acquisitionSource: text('acquisition_source').notNull().default('unknown'),
    acquisitionDetail: text('acquisition_detail'),
    emailConsent: consentStatus('email_consent').notNull().default('Subscribed'),
    smsConsent: consentStatus('sms_consent').notNull().default('Subscribed'),
    whatsappConsent: consentStatus('whatsapp_consent').notNull().default('Subscribed'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('contacts_name_idx').on(table.lastName, table.firstName),
    uniqueIndex('contacts_owner_email_unique').on(table.ownerId, table.email),
  ],
);

export const contactCategories = pgTable('contact_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerId: text('owner_id').notNull(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('contact_categories_owner_name_unique').on(table.ownerId, table.name)]);

export const audiences = pgTable('audiences', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerId: text('owner_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  type: text('type').notNull().default('static'),
  rules: text('rules').notNull().default('[]'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('audiences_owner_name_unique').on(table.ownerId, table.name)]);

export const audienceMembers = pgTable(
  'audience_members',
  {
    audienceId: uuid('audience_id').notNull().references(() => audiences.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id').notNull().references(() => contacts.id, { onDelete: 'cascade' }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.audienceId, table.contactId] })],
);

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    channel: text('channel').notNull().default('Email'),
    status: text('status').notNull().default('Draft'),
    objective: text('objective').notNull().default(''),
    subject: text('subject').notNull(),
    blocks: text('blocks').notNull().default('[]'),
    includedAudiences: text('included_audiences').array().notNull().default([]),
    includedContactIds: text('included_contact_ids').array().notNull().default([]),
    excludedAudiences: text('excluded_audiences').array().notNull().default([]),
    excludedContacts: text('excluded_contacts').array().notNull().default([]),
    attachmentNames: text('attachment_names').array().notNull().default([]),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    recipientCount: integer('recipient_count').notNull().default(0),
    deliveredCount: integer('delivered_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    deliveredContactIds: text('delivered_contact_ids').array().notNull().default([]),
    failedContactIds: text('failed_contact_ids').array().notNull().default([]),
    zohoListKey: text('zoho_list_key'),
    zohoCampaignKey: text('zoho_campaign_key'),
    whatsappTemplate: text('whatsapp_template'),
    whatsappSender: text('whatsapp_sender'),
    whatsappMergeInfo: text('whatsapp_merge_info').notNull().default('{}'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('campaigns_status_schedule_idx').on(table.status, table.scheduledAt),
    uniqueIndex('campaigns_owner_name_unique').on(table.ownerId, table.name),
  ],
);

export const templates = pgTable(
  'templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: text('owner_id').notNull(),
    name: text('name').notNull(),
    channel: text('channel').notNull().default('Email'),
    subject: text('subject').notNull().default(''),
    body: text('body').notNull().default(''),
    emailBlocks: text('email_blocks').notNull().default('[]'),
    attachments: text('attachments').array().notNull().default([]),
    objective: text('objective').notNull().default(''),
    whatsappTemplate: text('whatsapp_template'),
    whatsappSender: text('whatsapp_sender'),
    whatsappMergeInfo: text('whatsapp_merge_info').notNull().default('{}'),
    isDefault: boolean('is_default').notNull().default(false),
    useCount: integer('use_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('templates_channel_idx').on(table.channel),
    uniqueIndex('templates_owner_name_unique').on(table.ownerId, table.name),
  ],
);

export const storedFiles = pgTable('stored_files', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerId: text('owner_id').notNull(),
  objectKey: text('object_key').notNull().unique(),
  originalName: text('original_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  isPrivate: boolean('is_private').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const campaignDeliveries = pgTable(
  'campaign_deliveries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    campaignId: uuid('campaign_id').notNull().references(() => campaigns.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id').notNull().references(() => contacts.id, { onDelete: 'cascade' }),
    providerMessageId: text('provider_message_id'),
    status: text('status').notNull().default('queued'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('campaign_deliveries_campaign_idx').on(table.campaignId),
    index('campaign_deliveries_contact_idx').on(table.contactId),
    uniqueIndex('campaign_deliveries_campaign_contact_unique').on(table.campaignId, table.contactId),
  ],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: text('owner_id').notNull(),
    actorId: text('actor_id').notNull(),
    actorName: text('actor_name').notNull(),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    details: text('details').notNull().default(''),
    eventType: text('event_type').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_events_owner_created_idx').on(table.ownerId, table.createdAt),
    index('audit_events_actor_created_idx').on(table.actorId, table.createdAt),
    index('audit_events_actor_type_idx').on(table.actorId, table.eventType),
  ],
);

export const workspaceSettings = pgTable('workspace_settings', {
  ownerId: text('owner_id').primaryKey(),
  organizationName: text('organization_name').notNull().default('Cephas People'),
  timezone: text('timezone').notNull().default('Africa/Lagos'),
  senderName: text('sender_name').notNull().default('Cephas People'),
  auditRetentionDays: integer('audit_retention_days').notNull().default(15),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().unique(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    userId: text('user_id').notNull(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    name: text('name').notNull().default(''),
    role: text('role').notNull().default('member'),
    permissions: text('permissions').notNull().default('[]'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.workspaceId] }),
    index('workspace_members_workspace_idx').on(table.workspaceId),
  ],
);

export const workspacePreferences = pgTable('workspace_preferences', {
  userId: text('user_id').primaryKey(),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const workspaceInvitations = pgTable(
  'workspace_invitations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    invitedEmail: text('invited_email').notNull(),
    role: text('role').notNull(),
    permissions: text('permissions').notNull().default('[]'),
    tokenHash: text('token_hash').notNull().unique(),
    inviterUserId: text('inviter_user_id').notNull(),
    status: text('status').notNull().default('Pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('workspace_invitations_workspace_idx').on(table.workspaceId, table.status),
  ],
);

export const privacyRequests = pgTable(
  'privacy_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerId: text('owner_id').notNull(),
    requestType: text('request_type').notNull(),
    email: text('email').notNull(),
    status: text('status').notNull().default('Received'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('privacy_requests_owner_created_idx').on(table.ownerId, table.createdAt)],
);

export const leadForms = pgTable('lead_forms', {
  id: uuid('id').defaultRandom().primaryKey(),
  ownerId: text('owner_id').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  slug: text('slug').notNull().unique(),
  fields: text('fields').notNull().default('[]'),
  status: text('status').notNull().default('active'),
  submitMessage: text('submit_message').notNull().default('Thanks for your response.'),
  responseCount: integer('response_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('lead_forms_owner_created_idx').on(table.ownerId, table.createdAt)]);

export const leadFormResponses = pgTable('lead_form_responses', {
  id: uuid('id').defaultRandom().primaryKey(),
  formId: uuid('form_id').notNull().references(() => leadForms.id, { onDelete: 'cascade' }),
  answers: text('answers').notNull().default('{}'),
  fieldSnapshot: text('field_snapshot').notNull().default('[]'),
  contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('lead_form_responses_form_submitted_idx').on(table.formId, table.submittedAt)]);
