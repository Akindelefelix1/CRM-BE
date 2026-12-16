import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import {
  audienceMembers,
  audiences,
  contactCategories,
  contacts,
  leadFormResponses,
  leadForms,
} from '../database/schema.js';
import { DatabaseService } from '../database/database.service.js';

type FormField = {
  id: string;
  label: string;
  type: string;
  required: boolean;
  options?: string[];
  contactField?: string;
};
const parseFields = (value: unknown): FormField[] => {
  if (!Array.isArray(value) || value.length < 1 || value.length > 100)
    throw new BadRequestException('Add between 1 and 100 form questions.');
  const allowedTypes = [
    'short',
    'paragraph',
    'email',
    'number',
    'date',
    'select',
    'radio',
    'checkbox',
  ];
  const fields = value.map((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new BadRequestException(`Question ${index + 1} is invalid.`);
    const field = raw as Record<string, unknown>;
    if (
      typeof field.label !== 'string' ||
      !field.label.trim() ||
      field.label.length > 300
    )
      throw new BadRequestException(`Question ${index + 1} needs a label.`);
    if (typeof field.type !== 'string' || !allowedTypes.includes(field.type))
      throw new BadRequestException(
        `Question ${index + 1} has an unsupported answer type.`,
      );
    const type = field.type;
    if (field.options !== undefined && !Array.isArray(field.options))
      throw new BadRequestException(`${field.label} options must be a list.`);
    if (
      Array.isArray(field.options) &&
      field.options.some((option) => typeof option !== 'string')
    )
      throw new BadRequestException(`${field.label} options must be text.`);
    const options = Array.isArray(field.options)
      ? [
          ...new Set(
            field.options.map((option) => option.trim()).filter(Boolean),
          ),
        ].slice(0, 100)
      : [];
    if (['select', 'radio', 'checkbox'].includes(type) && !options.length)
      throw new BadRequestException(
        `${field.label} needs at least one choice.`,
      );
    const contactField = [
      'firstName',
      'lastName',
      'email',
      'phone',
      'organization',
    ].includes(String(field.contactField))
      ? String(field.contactField)
      : undefined;
    const id =
      typeof field.id === 'string' && field.id.trim()
        ? field.id.trim()
        : `q${index}`;
    if (
      id.length > 120 ||
      ['__proto__', 'prototype', 'constructor'].includes(id)
    )
      throw new BadRequestException(`Question ${index + 1} has an invalid ID.`);
    return {
      id,
      label: field.label.trim(),
      type,
      required: field.required === true,
      options,
      contactField,
    };
  });
  if (new Set(fields.map((field) => field.id)).size !== fields.length)
    throw new BadRequestException('Every question must have a unique ID.');
  const mappedFields = fields.filter((field) => field.contactField);
  if (
    new Set(mappedFields.map((field) => field.contactField)).size !==
    mappedFields.length
  )
    throw new BadRequestException(
      'Each contact field can only be mapped from one question.',
    );
  const emailField = fields.find((field) => field.contactField === 'email');
  if (!emailField || !emailField.required || emailField.type !== 'email') {
    throw new BadRequestException(
      'Add a required Email question and map it to the Email contact field so every respondent can be added to Contacts.',
    );
  }
  return fields;
};

@Injectable()
export class LeadFormsService {
  constructor(private readonly database: DatabaseService) {}

  async list(ownerId: string) {
    const rows = await this.database.db
      .select()
      .from(leadForms)
      .where(eq(leadForms.ownerId, ownerId))
      .orderBy(desc(leadForms.updatedAt));
    return rows.map((row) => this.publicShape(row));
  }
  async get(id: string, ownerId: string) {
    const row = await this.findOwned(id, ownerId);
    const responses = await this.database.db
      .select()
      .from(leadFormResponses)
      .where(eq(leadFormResponses.formId, id))
      .orderBy(desc(leadFormResponses.submittedAt));
    return {
      ...this.publicShape(row),
      responses: responses.map((response) => ({
        ...response,
        answers: this.json(response.answers, {}),
      })),
    };
  }
  async create(input: unknown, ownerId: string) {
    const body = this.object(input);
    const title = this.title(body.title);
    const fields = parseFields(body.fields);
    const slug = await this.uniqueSlug(title);
    const [row] = await this.database.db
      .insert(leadForms)
      .values({
        ownerId,
        title,
        description: this.string(body.description, 5000),
        fields: JSON.stringify(fields),
        slug,
        submitMessage:
          this.string(body.submitMessage, 500) || 'Thanks for your response.',
        status: body.status === 'inactive' ? 'inactive' : 'active',
      })
      .returning();
    return this.publicShape(row);
  }
  async update(id: string, input: unknown, ownerId: string) {
    await this.findOwned(id, ownerId);
    const body = this.object(input);
    const patch: Partial<typeof leadForms.$inferInsert> = {
      updatedAt: new Date(),
    };
    if ('title' in body) patch.title = this.title(body.title);
    if ('description' in body)
      patch.description = this.string(body.description, 5000);
    if ('fields' in body)
      patch.fields = JSON.stringify(parseFields(body.fields));
    if ('submitMessage' in body)
      patch.submitMessage =
        this.string(body.submitMessage, 500) || 'Thanks for your response.';
    const [row] = await this.database.db
      .update(leadForms)
      .set(patch)
      .where(and(eq(leadForms.id, id), eq(leadForms.ownerId, ownerId)))
      .returning();
    return this.publicShape(row);
  }
  async setStatus(id: string, input: unknown, ownerId: string) {
    const body = this.object(input);
    if (body.status !== 'active' && body.status !== 'inactive')
      throw new BadRequestException('Status must be active or inactive.');
    const [row] = await this.database.db
      .update(leadForms)
      .set({ status: body.status, updatedAt: new Date() })
      .where(and(eq(leadForms.id, id), eq(leadForms.ownerId, ownerId)))
      .returning();
    if (!row) throw new NotFoundException('Form not found');
    return this.publicShape(row);
  }
  async remove(id: string, input: unknown, ownerId: string) {
    const row = await this.findOwned(id, ownerId);
    const body = this.object(input);
    if (body.confirmation !== row.title)
      throw new BadRequestException(
        'Type the exact form title to confirm deletion.',
      );
    await this.database.db
      .delete(leadForms)
      .where(and(eq(leadForms.id, id), eq(leadForms.ownerId, ownerId)));
    return { deleted: true, id };
  }
  async getPublic(slug: string) {
    const [row] = await this.database.db
      .select()
      .from(leadForms)
      .where(eq(leadForms.slug, slug))
      .limit(1);
    if (!row || row.status !== 'active')
      throw new NotFoundException('This form is unavailable.');
    const { id, title, description, fields, submitMessage } = row;
    return {
      id,
      title,
      description,
      fields: this.json<FormField[]>(fields, []),
      submitMessage,
    };
  }
  async submit(slug: string, input: unknown) {
    const [form] = await this.database.db
      .select()
      .from(leadForms)
      .where(eq(leadForms.slug, slug))
      .limit(1);
    if (!form || form.status !== 'active')
      throw new NotFoundException('This form is unavailable.');
    const body = this.object(input);
    const answers = this.object(body.answers);
    const fields = this.json<FormField[]>(form.fields, []);
    const clean: Record<string, unknown> = Object.create(null) as Record<
      string,
      unknown
    >;
    for (const field of fields) {
      const answer = answers[field.id];
      const hasAnswer = Array.isArray(answer)
        ? answer.length > 0
        : typeof answer === 'string'
          ? Boolean(answer.trim())
          : answer !== undefined && answer !== null;
      if (!hasAnswer && field.required)
        throw new BadRequestException(`${field.label} is required.`);
      if (!hasAnswer) continue;
      if (
        field.type === 'checkbox'
          ? !Array.isArray(answer) ||
            answer.some((item) => typeof item !== 'string')
          : typeof answer !== 'string'
      )
        throw new BadRequestException(`${field.label} has an invalid answer.`);
      if (typeof answer === 'string' && answer.length > 5000)
        throw new BadRequestException(`${field.label} is too long.`);
      if (['select', 'radio', 'checkbox'].includes(field.type)) {
        const selected = Array.isArray(answer) ? answer : [answer];
        if (
          selected.some(
            (option) =>
              typeof option !== 'string' || !field.options?.includes(option),
          )
        )
          throw new BadRequestException(
            `${field.label} contains an invalid choice.`,
          );
        if (field.type !== 'checkbox' && selected.length > 1)
          throw new BadRequestException(`${field.label} allows one choice.`);
      }
      if (
        field.type === 'email' &&
        typeof answer === 'string' &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer.trim())
      )
        throw new BadRequestException(
          `${field.label} must be a valid email address.`,
        );
      if (
        field.type === 'number' &&
        typeof answer === 'string' &&
        (!/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(answer.trim()) ||
          !Number.isFinite(Number(answer.trim())))
      )
        throw new BadRequestException(`${field.label} must be a valid number.`);
      if (field.type === 'date' && typeof answer === 'string') {
        const date = new Date(`${answer}T00:00:00Z`);
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(answer) ||
          Number.isNaN(date.valueOf()) ||
          date.toISOString().slice(0, 10) !== answer
        )
          throw new BadRequestException(`${field.label} must be a valid date.`);
      }
      clean[field.id] =
        field.type === 'email' && typeof answer === 'string'
          ? answer.trim()
          : answer;
    }
    const mapped = new Map(
      fields
        .filter(
          (field) => field.contactField && typeof clean[field.id] === 'string',
        )
        .map((field) => [field.contactField!, clean[field.id] as string]),
    );
    const email = mapped.get('email')?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new BadRequestException(
        'A valid email address is required to save this response as a contact.',
      );
    await this.database.db.transaction(async (tx) => {
      await tx
        .insert(contactCategories)
        .values({ ownerId: form.ownerId, name: 'Lead' })
        .onConflictDoNothing();
      const firstName =
        mapped.get('firstName')?.trim() ||
        email.split('@')[0].slice(0, 100) ||
        'Form respondent';
      const values = {
        ownerId: form.ownerId,
        firstName,
        lastName: mapped.get('lastName') ?? '',
        email,
        phone: mapped.get('phone') ?? null,
        organization: mapped.get('organization') ?? null,
        category: 'Lead',
        tags: ['lead-form'],
        acquisitionSource: 'form',
        acquisitionDetail: form.title,
        emailConsent: 'Pending' as const,
        smsConsent: 'Pending' as const,
        whatsappConsent: 'Pending' as const,
      };
      const [insertedContact] = await tx
        .insert(contacts)
        .values(values)
        .onConflictDoNothing({ target: [contacts.ownerId, contacts.email] })
        .returning({ id: contacts.id });
      const contactId =
        insertedContact?.id ??
        (
          await tx
            .select({ id: contacts.id })
            .from(contacts)
            .where(
              and(
                eq(contacts.ownerId, form.ownerId),
                eq(contacts.email, email),
              ),
            )
            .limit(1)
        )[0]?.id;
      if (!contactId)
        throw new BadRequestException(
          'Could not save this respondent as a contact.',
        );

      const audienceName = `Responses - ${form.slug}`;
      let [audience] = await tx
        .select({ id: audiences.id })
        .from(audiences)
        .where(
          and(
            eq(audiences.ownerId, form.ownerId),
            eq(audiences.name, audienceName),
          ),
        )
        .limit(1);
      if (!audience) {
        [audience] = await tx
          .insert(audiences)
          .values({
            ownerId: form.ownerId,
            name: audienceName,
            description: `Respondents to the "${form.title}" form.`,
            type: 'static',
            rules: '[]',
          })
          .onConflictDoNothing()
          .returning({ id: audiences.id });
        audience ??= (
          await tx
            .select({ id: audiences.id })
            .from(audiences)
            .where(
              and(
                eq(audiences.ownerId, form.ownerId),
                eq(audiences.name, audienceName),
              ),
            )
            .limit(1)
        )[0];
      }
      if (!audience)
        throw new BadRequestException(
          'Could not create an audience for this form.',
        );
      await tx
        .insert(audienceMembers)
        .values({ audienceId: audience.id, contactId })
        .onConflictDoNothing();
      await tx
        .insert(leadFormResponses)
        .values({ formId: form.id, answers: JSON.stringify(clean), contactId });
      await tx
        .update(leadForms)
        .set({
          responseCount: sql`${leadForms.responseCount} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(leadForms.id, form.id));
    });
    return { submitted: true, message: form.submitMessage };
  }
  private async findOwned(id: string, ownerId: string) {
    const [row] = await this.database.db
      .select()
      .from(leadForms)
      .where(and(eq(leadForms.id, id), eq(leadForms.ownerId, ownerId)))
      .limit(1);
    if (!row) throw new NotFoundException('Form not found');
    return row;
  }
  private publicShape(row: typeof leadForms.$inferSelect) {
    return { ...row, fields: this.json<FormField[]>(row.fields, []) };
  }
  private json<T>(value: string, fallback: T): T {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  private object(input: unknown): Record<string, any> {
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new BadRequestException('A valid object is required.');
    return input as Record<string, any>;
  }
  private string(value: unknown, max: number): string {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string')
      throw new BadRequestException('Text values must be strings.');
    return value.trim().slice(0, max);
  }
  private title(value: unknown): string {
    const title = this.string(value, 200);
    if (!title) throw new BadRequestException('Form title is required.');
    return title;
  }
  private async uniqueSlug(title: string): Promise<string> {
    const base =
      title
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 45) || 'form';
    for (let i = 0; i < 5; i++) {
      const slug = `${base}-${randomBytes(4).toString('hex')}`;
      const [match] = await this.database.db
        .select({ id: leadForms.id })
        .from(leadForms)
        .where(eq(leadForms.slug, slug))
        .limit(1);
      if (!match) return slug;
    }
    throw new BadRequestException(
      'Could not generate a public link. Try again.',
    );
  }
}
