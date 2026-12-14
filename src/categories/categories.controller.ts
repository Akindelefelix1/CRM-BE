import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { CategoriesService } from './categories.service.js';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get() list(@Req() req: AuthenticatedRequest) { return this.categories.list(ownerIdFromRequest(req)); }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) { return this.categories.create(body, ownerIdFromRequest(req)); }
  @Patch(':name') rename(@Req() req: AuthenticatedRequest, @Param('name') name: string, @Body() body: Record<string, unknown>) { return this.categories.rename(name, body, ownerIdFromRequest(req)); }
  @Delete(':name') remove(@Req() req: AuthenticatedRequest, @Param('name') name: string, @Body() body: Record<string, unknown>) { return this.categories.remove(name, body, ownerIdFromRequest(req)); }
}
