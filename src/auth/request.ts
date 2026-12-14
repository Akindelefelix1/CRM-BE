import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

export type AuthenticatedRequest = Request & {
  authUserId?: string;
  authEmail?: string;
  authName?: string;
  workspaceId?: string;
  workspaceOwnerId?: string;
  workspaceRole?: string;
  workspacePermissions?: string[];
};

export function ownerIdFromRequest(request: AuthenticatedRequest): string {
  if (!request.workspaceOwnerId) throw new UnauthorizedException('A valid workspace membership is required');
  return request.workspaceOwnerId;
}
