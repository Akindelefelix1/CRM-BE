import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/request.js';
import { ownerIdFromRequest } from '../auth/request.js';
import { SkipWorkspace } from '../auth/public.decorator.js';
import { TeamService } from './team.service.js';

@Controller('team')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get('context') context(@Req() req: AuthenticatedRequest) {
    return this.team.context(req.authUserId!, req.workspaceId!);
  }

  @Get() list(@Req() req: AuthenticatedRequest) {
    return this.team.list(req.workspaceId!);
  }

  @Post('invitations') invite(@Req() req: AuthenticatedRequest, @Body() body: Record<string, unknown>) {
    return this.team.invite(ownerIdFromRequest(req), req.authUserId!, req.workspacePermissions ?? [], body);
  }

  @Post('invitations/accept') @SkipWorkspace()
  accept(@Req() req: AuthenticatedRequest, @Body('token') token: unknown) {
    return this.team.accept(token, req.authUserId!, req.authEmail ?? '', req.authName ?? '');
  }

  @Delete('invitations/:id') cancelInvitation(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.team.cancelInvitation(ownerIdFromRequest(req), id);
  }

  @Patch('members/:userId') updateMember(@Req() req: AuthenticatedRequest, @Param('userId') userId: string, @Body() body: Record<string, unknown>) {
    return this.team.updateMember(ownerIdFromRequest(req), userId, req.authUserId!, req.workspacePermissions ?? [], body);
  }

  @Delete('members/:userId') removeMember(@Req() req: AuthenticatedRequest, @Param('userId') userId: string) {
    return this.team.removeMember(ownerIdFromRequest(req), userId, req.authUserId!);
  }

  @Patch('active-workspace') setActiveWorkspace(@Req() req: AuthenticatedRequest, @Body('workspaceId') id: unknown) {
    return this.team.setActiveWorkspace(req.authUserId!, id);
  }
}
