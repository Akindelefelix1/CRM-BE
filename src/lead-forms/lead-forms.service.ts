import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, lt, or, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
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
        ]
      : [];
    if (options.length > 100)
      throw new BadRequestException(
        `${field.label} may have up to 100 choices.`,
      );
    if (options.some((option) => option.length > 500))
      throw new BadRequestException(
        `${field.label} choices may not exceed 500 characters.`,
      );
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
    return Promise.all(
      rows.map(async (row) =>
        this.publicShape(await this.ensureEmailQuestion(row)),
      ),
    );
  }
  async get(
    id: string,
    ownerId: string,
    limitValue?: string,
    offsetValue?: string,
    beforeValue?: string,
    beforeIdValue?: string,
  ) {
    const row = await this.ensureEmailQuestion(
      await this.findOwned(id, ownerId),
    );
    const limit = this.readPageValue(limitValue, 50, 100, 'limit');
    const offset =
      beforeValue || beforeIdValue
        ? 0
        : this.readPageValue(offsetValue, 0, 1_000_000, 'offset');
    const conditions = [eq(leadFormResponses.formId, id)];
    if (beforeValue || beforeIdValue) {
      const before = new Date(beforeValue ?? '');
      if (
        !beforeValue ||
        !beforeIdValue ||
        Number.isNaN(before.valueOf()) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          beforeIdValue,
        )
      )
        throw new BadRequestException('A valid response cursor is required.');
      conditions.push(
        or(
          lt(leadFormResponses.submittedAt, before),
          and(
            eq(leadFormResponses.submittedAt, before),
            lt(leadFormResponses.id, beforeIdValue),
          ),
        )!,
      );
    }
    const responseRows = await this.database.db
      .select()
      .from(leadFormResponses)
      .where(and(...conditions))
      .orderBy(desc(leadFormResponses.submittedAt), desc(leadFormResponses.id))
      .limit(limit + 1)
      .offset(offset);
    const responseHasMore = responseRows.length > limit;
    const responses = responseRows.slice(0, limit);
    return {
      ...this.publicShape(row),
      responseTotal: row.responseCount,
      responseLimit: limit,
      responseOffset: offset,
      responseHasMore,
      responses: responses.map((response) => ({
        ...response,
        answers: this.json(response.answers, {}),
        fieldSnapshot: this.json<FormField[]>(response.fieldSnapshot, []),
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
    if (body.confirmation !== row.title || body.confirmationPhrase !== 'DELETE')
      throw new BadRequestException(
        'Confirm the exact form title and type DELETE to confirm removal.',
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
    const compatibleRow = await this.ensureEmailQuestion(row);
    const { id, title, description, fields, submitMessage } = compatibleRow;
    return {
      id,
      title,
      description,
      fields: this.json<FormField[]>(fields, []),
      submitMessage,
      version: this.fieldsVersion(compatibleRow.fields),
    };
  }
  async submit(slug: string, input: unknown) {
    let [form] = await this.database.db
      .select()
      .from(leadForms)
      .where(eq(leadForms.slug, slug))
      .limit(1);
    if (!form || form.status !== 'active')
      throw new NotFoundException('This form is unavailable.');
    form = await this.ensureEmailQuestion(form);
    const body = this.object(input);
    if (
      body.version !== undefined &&
      (typeof body.version !== 'string' ||
        body.version !== this.fieldsVersion(form.fields))
    )
      throw new ConflictException(
        'This form was updated while you were filling it. Review the latest questions and try again.',
      );
    const answers = this.object(body.answers);
    const fields = this.json<FormField[]>(form.fields, []);
    if (JSON.stringify(answers).length > 600_000)
      throw new BadRequestException('Your response is too large.');
    const knownFieldIds = new Set(fields.map((field) => field.id));
    if (Object.keys(answers).some((id) => !knownFieldIds.has(id)))
      throw new BadRequestException(
        'Your response contains an unknown question.',
      );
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
    if (
      !email ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      throw new BadRequestException(
        'A valid email address is required to save this response as a contact.',
      );
    const contactFieldLimits: Record<string, number> = {
      firstName: 120,
      lastName: 120,
      email: 254,
      phone: 50,
      organization: 200,
    };
    for (const field of fields) {
      const answer = clean[field.id];
      if (
        field.contactField &&
        typeof answer === 'string' &&
        answer.length > contactFieldLimits[field.contactField]
      )
        throw new BadRequestException(
          `${field.label} is too long to save as a contact field.`,
        );
    }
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
      await tx.insert(leadFormResponses).values({
        formId: form.id,
        answers: JSON.stringify(clean),
        fieldSnapshot: JSON.stringify(
          fields.map(({ id, label }) => ({ id, label })),
        ),
        contactId,
        submittedAt: new Date(),
      });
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
  private async ensureEmailQuestion(
    row: typeof leadForms.$inferSelect,
  ): Promise<typeof leadForms.$inferSelect> {
    const fields = this.json<FormField[]>(row.fields, []);
    let emailMapped = false;
    const compatibleFields = fields.map((field) => {
      if (field.contactField !== 'email') return field;
      if (emailMapped) return { ...field, contactField: undefined };
      emailMapped = true;
      return {
        ...field,
        label: field.label || 'Email address',
        type: 'email',
        required: true,
        options: [],
      };
    });
    if (!emailMapped) {
      const ids = new Set(fields.map((field) => field.id));
      let id = `email-${row.id}`;
      while (ids.has(id)) id = `email-${randomBytes(8).toString('hex')}`;
      compatibleFields.push({
        id,
        label: 'Email address',
        type: 'email',
        required: true,
        options: [],
        contactField: 'email',
      });
    }
    const serialized = JSON.stringify(compatibleFields);
    if (serialized === row.fields) return row;
    const [updated] = await this.database.db
      .update(leadForms)
      .set({ fields: serialized, updatedAt: new Date() })
      .where(and(eq(leadForms.id, row.id), eq(leadForms.fields, row.fields)))
      .returning();
    if (updated) return updated;
    const [latest] = await this.database.db
      .select()
      .from(leadForms)
      .where(eq(leadForms.id, row.id))
      .limit(1);
    if (!latest) throw new NotFoundException('This form is unavailable.');
    return this.ensureEmailQuestion(latest);
  }
  private publicShape(row: typeof leadForms.$inferSelect) {
    return { ...row, fields: this.json<FormField[]>(row.fields, []) };
  }
  private fieldsVersion(fields: string) {
    return createHash('sha256').update(fields).digest('hex');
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
      const slug = `${base}-${randomBytes(16).toString('hex')}`;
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

  private readPageValue(
    value: string | undefined,
    fallback: number,
    maximum: number,
    name: string,
  ) {
    if (value === undefined) return fallback;
    if (!/^\d+$/.test(value))
      throw new BadRequestException(`${name} must be a non-negative integer.`);
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed > maximum)
      throw new BadRequestException(`${name} exceeds the supported limit.`);
    return parsed;
  }
}
