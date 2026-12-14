import { Body, Controller, Get, Header, Param, Patch, Post, Req } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { CampaignsService } from './campaigns.service.js';

@Controller('campaigns')
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get() list(@Req() req: AuthenticatedRequest) { return this.campaigns.list(ownerIdFromRequest(req)); }
  @Get('sms/provider-status') smsProviderStatus() { return this.campaigns.smsProviderStatus(); }
  @Post('termii/test-connection') testTermiiConnection() { return this.campaigns.testTermiiConnection(); }
  @Get('whatsapp/provider-status') whatsappProviderStatus() { return this.campaigns.whatsappProviderStatus(); }
  @Post('zoho/test-connection') testZohoConnection() { return this.campaigns.testZohoConnection(); }
  @Post(':id/whatsapp-delivery') refreshWhatsAppDelivery(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.campaigns.refreshWhatsAppDelivery(id, ownerIdFromRequest(req)); }
  @Post('test') sendTest(@Body() body: Record<string, unknown>) { return this.campaigns.sendTest(body); }
  @Get(':id/content') @Public() @Header('Content-Type', 'text/html; charset=utf-8') content(@Param('id') id: string) { return this.campaigns.content(id); }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) { return this.campaigns.create(body, ownerIdFromRequest(req)); }
  @Patch(':id') update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.campaigns.update(id, body, ownerIdFromRequest(req)); }
  @Post(':id/request-approval') requestApproval(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.campaigns.requestApproval(id, ownerIdFromRequest(req)); }
  @Post(':id/approve') approve(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.campaigns.approve(id, ownerIdFromRequest(req)); }
  @Post(':id/schedule') schedule(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.campaigns.schedule(id, ownerIdFromRequest(req)); }
  @Post(':id/send') send(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.campaigns.sendNow(id, ownerIdFromRequest(req)); }
  @Post(':id/cancel') cancel(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.campaigns.cancel(id, ownerIdFromRequest(req)); }
  @Patch(':id/pause') pause(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body('paused') paused: unknown) {
    return this.campaigns.pause(id, paused === true, ownerIdFromRequest(req));
  }
}
