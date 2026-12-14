import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { AudiencesService } from './audiences.service.js';

@Controller('audiences')
export class AudiencesController {
  constructor(private readonly audiences: AudiencesService) {}

  @Get() list(@Req() req: AuthenticatedRequest) { return this.audiences.list(ownerIdFromRequest(req)); }
  @Get(':id') get(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.audiences.get(id, ownerIdFromRequest(req)); }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) { return this.audiences.create(body, ownerIdFromRequest(req)); }
  @Patch(':id') update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.audiences.update(id, body, ownerIdFromRequest(req)); }
  @Delete(':id') remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.audiences.remove(id, ownerIdFromRequest(req)); }
  @Post(':id/members') addMembers(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body('contactIds') ids: string[]) { return this.audiences.addMembers(id, ids, ownerIdFromRequest(req)); }
  @Delete(':id/members/:contactId') removeMember(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Param('contactId') contactId: string) { return this.audiences.removeMember(id, contactId, ownerIdFromRequest(req)); }
}
