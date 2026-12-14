import { Controller, Get, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { AnalyticsService } from './analytics.service.js';

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  getReport(@Req() req: AuthenticatedRequest, @Query('period') period?: string) {
    return this.analytics.getReport(ownerIdFromRequest(req), period);
  }
}
