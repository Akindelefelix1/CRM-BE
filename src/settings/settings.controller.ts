import { BadRequestException, Body, Controller, Get, Patch, Post, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { SettingsService } from './settings.service.js';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get(@Req() request: AuthenticatedRequest) {
    return this.settings.get(ownerIdFromRequest(request));
  }

  @Patch()
  update(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.settings.update(ownerIdFromRequest(request), this.record(body));
  }

  @Post('privacy-requests')
  createPrivacyRequest(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    return this.settings.createPrivacyRequest(ownerIdFromRequest(request), this.record(body));
  }

  private record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('A valid settings object is required');
    }
    return value as Record<string, unknown>;
  }
}
