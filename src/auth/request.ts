import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';

export type AuthenticatedRequest = Request & { authUserId?: string };

export function ownerIdFromRequest(request: AuthenticatedRequest): string {
  if (!request.authUserId) throw new UnauthorizedException('A valid sign-in is required');
  return request.authUserId;
}
