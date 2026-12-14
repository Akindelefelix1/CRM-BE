import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { ContactsService } from './contacts.service.js';
import { MailService } from './mail.service.js';
import { TermiiService } from '../campaigns/termii.service.js';

@Controller('contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService, private readonly mail: MailService, private readonly termii: TermiiService) {}

  @Get() list(@Req() request: AuthenticatedRequest, @Query('search') search?: string) { return this.contacts.list(search, ownerIdFromRequest(request)); }
  @Post('bulk') createMany(@Req() request: AuthenticatedRequest, @Body('contacts') rows: unknown) { return this.contacts.createMany(rows, ownerIdFromRequest(request)); }
  @Post('bulk-delete') removeMany(@Req() request: AuthenticatedRequest, @Body('contactIds') ids: unknown) { return this.contacts.removeMany(ids, ownerIdFromRequest(request)); }
  @Get(':id') get(@Req() request: AuthenticatedRequest, @Param('id') id: string) { return this.contacts.get(id, ownerIdFromRequest(request)); }
  @Post() create(@Req() request: AuthenticatedRequest, @Body() body: Record<string, unknown>) { return this.contacts.create(body, ownerIdFromRequest(request)); }
  @Post(':id/merge') merge(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.contacts.merge(id, body, ownerIdFromRequest(request)); }
  @Post(':id/email') async sendEmail(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    const contact = await this.contacts.get(id, ownerIdFromRequest(request));
    return this.mail.sendContactEmail(contact, body);
  }
  @Post(':id/sms') async sendSms(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    const contact = await this.contacts.get(id, ownerIdFromRequest(request));
    if (contact.smsConsent !== 'Subscribed') throw new BadRequestException('SMS consent is not subscribed. Update the contact\'s SMS consent before sending.');
    if (!contact.phone) throw new BadRequestException('Add a phone number to this contact before sending SMS.');
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new BadRequestException('SMS message is required.');
    const message = (body as Record<string, unknown>).message;
    if (typeof message !== 'string') throw new BadRequestException('SMS message is required.');
    return this.termii.sendSingle(contact.phone, message);
  }
  @Patch(':id') update(@Req() request: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.contacts.update(id, body, ownerIdFromRequest(request)); }
  @Delete(':id') remove(@Req() request: AuthenticatedRequest, @Param('id') id: string) { return this.contacts.remove(id, ownerIdFromRequest(request)); }
}
