import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { TemplatesService } from './templates.service.js';

@Controller('templates')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get() list(@Req() req: AuthenticatedRequest) { return this.templates.list(ownerIdFromRequest(req)); }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) { return this.templates.create(body, ownerIdFromRequest(req)); }
  @Patch(':id') update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: Record<string, unknown>) { return this.templates.update(id, body, ownerIdFromRequest(req)); }
  @Post(':id/use') use(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.templates.use(id, ownerIdFromRequest(req)); }
  @Delete(':id') remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) { return this.templates.remove(id, ownerIdFromRequest(req)); }
}
