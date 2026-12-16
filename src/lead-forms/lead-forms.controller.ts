import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { LeadFormsService } from './lead-forms.service.js';

@Controller('lead-forms')
export class LeadFormsController {
  constructor(private readonly forms: LeadFormsService) {}

  @Public() @Get('public/:slug') getPublic(@Param('slug') slug: string) {
    return this.forms.getPublic(slug);
  }
  @Public() @Post('public/:slug/responses') submit(
    @Param('slug') slug: string,
    @Body() body: unknown,
  ) {
    return this.forms.submit(slug, body);
  }
  @Get() list(@Req() req: AuthenticatedRequest) {
    this.requireAdmin(req);
    return this.forms.list(ownerIdFromRequest(req));
  }
  @Get(':id') get(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('before') before?: string,
    @Query('beforeId') beforeId?: string,
  ) {
    this.requireAdmin(req);
    return this.forms.get(
      id,
      ownerIdFromRequest(req),
      limit,
      offset,
      before,
      beforeId,
    );
  }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    this.requireAdmin(req);
    return this.forms.create(body, ownerIdFromRequest(req));
  }
  @Patch(':id') update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.requireAdmin(req);
    return this.forms.update(id, body, ownerIdFromRequest(req));
  }
  @Patch(':id/status') setStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.requireAdmin(req);
    return this.forms.setStatus(id, body, ownerIdFromRequest(req));
  }
  @Delete(':id') remove(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    this.requireAdmin(req);
    return this.forms.remove(id, body, ownerIdFromRequest(req));
  }
  private requireAdmin(req: AuthenticatedRequest) {
    if (!['admin', 'super_admin'].includes(req.workspaceRole ?? ''))
      throw new ForbiddenException(
        'Only workspace admins can manage lead forms.',
      );
  }
}
