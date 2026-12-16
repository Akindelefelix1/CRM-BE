import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { JWTPayload } from 'jose';
import { workspaceMembers, workspacePreferences, workspaceSettings, workspaces } from '../database/schema.js';
import { DatabaseService } from '../database/database.service.js';
import type { AuthenticatedRequest } from './request.js';
import { rolePermissions, type MemberRole, type PermissionKey } from './permissions.js';
import { IS_PUBLIC_KEY, SKIP_WORKSPACE_KEY } from './public.decorator.js';

@Injectable()
export class NeonAuthGuard implements CanActivate {
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly reflector: Reflector, private readonly database: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const authBaseUrl = process.env.NEON_AUTH_BASE_URL?.trim();
    if (!authBaseUrl) {
      throw new ServiceUnavailableException('API authentication is not configured');
    }
    let issuer: string;
    let jwksUrl: string;
    try {
      const authUrl = new URL(authBaseUrl);
      issuer = authUrl.origin;
      const configuredJwksUrl = process.env.NEON_AUTH_JWKS_URL?.trim();
      jwksUrl = configuredJwksUrl || `${authBaseUrl.replace(/\/$/, '')}/.well-known/jwks.json`;
      new URL(jwksUrl);
    } catch {
      throw new ServiceUnavailableException('Neon Auth base URL is invalid');
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const match = typeof authorization === 'string'
      ? /^Bearer\s+([A-Za-z0-9._~-]+)$/i.exec(authorization)
      : null;
    if (!match) throw new UnauthorizedException('A valid sign-in is required');

    let payload: JWTPayload;
    try {
      this.jwks ??= createRemoteJWKSet(new URL(jwksUrl));
      ({ payload } = await jwtVerify(match[1], this.jwks, { issuer }));
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('The sign-in token is invalid or expired');
    }
    if (typeof payload.sub !== 'string' || !payload.sub) {
      throw new UnauthorizedException('The access token has no account identity');
    }
    request.authUserId = payload.sub;
    request.authEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    request.authName = typeof payload.name === 'string' ? payload.name.trim() : '';
    const skipWorkspace = this.reflector.getAllAndOverride<boolean>(SKIP_WORKSPACE_KEY, [
      context.getHandler(), context.getClass(),
    ]);
    if (!skipWorkspace) await this.attachWorkspace(context, request);
    return true;
  }

  private async attachWorkspace(context: ExecutionContext, request: AuthenticatedRequest) {
    const userId = request.authUserId!;
    let memberships = await this.database.db.select({
      member: workspaceMembers,
      workspace: workspaces,
    }).from(workspaceMembers).innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, userId));

    if (!memberships.length) {
      const name = request.authName || 'My Workspace';
      await this.database.db.transaction(async (tx) => {
        await tx.insert(workspaces).values({ id: userId, ownerId: userId, name }).onConflictDoNothing();
        await tx.insert(workspaceMembers).values({
          userId, workspaceId: userId, email: request.authEmail || '', name: request.authName || '',
          role: 'super_admin', permissions: '[]', isDefault: true,
        }).onConflictDoNothing();
        await tx.insert(workspaceSettings).values({
          ownerId: userId, organizationName: name, timezone: 'Africa/Lagos', senderName: name,
        }).onConflictDoNothing();
      });
      memberships = await this.database.db.select({
        member: workspaceMembers,
        workspace: workspaces,
      }).from(workspaceMembers).innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
        .where(eq(workspaceMembers.userId, userId));
    }

    const requestedWorkspace = request.headers['x-workspace-id'];
    const requestedId = typeof requestedWorkspace === 'string' ? requestedWorkspace : undefined;
    let active = requestedId ? memberships.find((item) => item.workspace.id === requestedId) : undefined;
    if (requestedId && !active) throw new ForbiddenException('You do not belong to that workspace');
    if (!active) {
      const [preference] = await this.database.db.select().from(workspacePreferences)
        .where(eq(workspacePreferences.userId, userId)).limit(1);
      active = memberships.find((item) => item.workspace.id === preference?.workspaceId) ??
        memberships.find((item) => item.member.isDefault) ?? memberships[0];
    }
    if (!active) throw new ForbiddenException('You are not a member of a workspace');

    request.workspaceId = active.workspace.id;
    request.workspaceOwnerId = active.workspace.ownerId;
    request.workspaceRole = active.member.role;
    request.workspacePermissions = this.memberPermissions(active.member.role, active.member.permissions);
    this.enforcePermission(context, request);
  }

  private memberPermissions(role: string, rawPermissions: string): string[] {
    if (role === 'super_admin') return [...rolePermissions.super_admin];
    let permissions: string[] | undefined;
    try {
      const parsed: unknown = JSON.parse(rawPermissions);
      permissions = Array.isArray(parsed) && parsed.every((value) => typeof value === 'string')
        ? parsed
        : rolePermissions[(role in rolePermissions ? role : 'member') as MemberRole];
    } catch { /* Use the selected role's defaults for older memberships. */ }
    permissions ??= rolePermissions[(role in rolePermissions ? role : 'member') as MemberRole];
    if (permissions.includes('team:manage') && !permissions.includes('settings:read')) permissions.push('settings:read');
    return permissions;
  }

  private enforcePermission(context: ExecutionContext, request: AuthenticatedRequest) {
    const required = this.permissionFor(request.method, request.path);
    if (required && !request.workspacePermissions?.includes(required)) {
      throw new ForbiddenException(`Your workspace role does not grant ${required} access`);
    }
  }

  private permissionFor(method: string, path: string): PermissionKey | undefined {
    const parts = path.split('/').filter(Boolean);
    const root = parts[0] === 'api' ? parts[1] : parts[0];
    const write = !['GET', 'HEAD'].includes(method.toUpperCase());
    if (root === 'contacts') return write ? 'contacts:write' : 'contacts:read';
    if (root === 'lead-forms') return write ? 'contacts:write' : 'contacts:read';
    if (root === 'audiences') return write ? 'audiences:write' : 'audiences:read';
    if (root === 'campaigns') {
      if (parts.includes('test-connection') || parts.includes('provider-status')) return write ? 'integrations:manage' : 'integrations:read';
      return write ? 'campaigns:write' : 'campaigns:read';
    }
    if (root === 'templates') return write ? 'templates:write' : 'templates:read';
    if (root === 'categories') return write ? 'categories:write' : 'categories:read';
    if (root === 'files') return write ? 'files:write' : 'files:read';
    if (root === 'analytics') return 'reports:read';
    if (root === 'audit-events') return 'audit:read';
    if (root === 'settings') return write ? 'settings:manage' : 'settings:read';
    if (root === 'team') {
      if (parts[1] === 'context' || parts[1] === 'active-workspace') return undefined;
      return 'team:manage';
    }
    return undefined;
  }
}
