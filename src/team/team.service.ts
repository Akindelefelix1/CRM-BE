import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { MailService } from '../contacts/mail.service.js';
import { rolePermissions, memberRoles, permissionKeys, type MemberRole, type PermissionKey } from '../auth/permissions.js';
import { workspaceInvitations, workspaceMembers, workspacePreferences, workspaces } from '../database/schema.js';

const hashToken = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class TeamService {
  constructor(private readonly database: DatabaseService, private readonly mail: MailService) {}

  async context(userId: string, activeWorkspaceId: string) {
    const rows = await this.database.db.select({ member: workspaceMembers, workspace: workspaces })
      .from(workspaceMembers).innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(eq(workspaceMembers.userId, userId));
    const active = rows.find((row) => row.workspace.id === activeWorkspaceId);
    if (!active) throw new ForbiddenException('You do not belong to that workspace');
    return {
      workspaceId: active.workspace.id,
      workspaceName: active.workspace.name,
      role: active.member.role,
      permissions: this.readPermissions(active.member.role, active.member.permissions),
      workspaces: rows.map(({ member, workspace }) => ({
        id: workspace.id,
        name: workspace.name,
        role: member.role,
        isActive: workspace.id === activeWorkspaceId,
      })),
    };
  }

  async list(workspaceId: string) {
    await this.expireInvitations(workspaceId);
    const [workspace] = await this.database.db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
    if (!workspace) throw new NotFoundException('Workspace not found');
    const members = await this.database.db.select().from(workspaceMembers)
      .where(eq(workspaceMembers.workspaceId, workspaceId)).orderBy(desc(workspaceMembers.createdAt));
    const invitations = await this.database.db.select().from(workspaceInvitations)
      .where(and(eq(workspaceInvitations.workspaceId, workspaceId), eq(workspaceInvitations.status, 'Pending')))
      .orderBy(desc(workspaceInvitations.createdAt));
    return {
      members: members.map((member) => ({
        userId: member.userId, email: member.email, name: member.name, role: member.role,
        permissions: this.readPermissions(member.role, member.permissions), isOwner: member.userId === workspace.ownerId,
        createdAt: member.createdAt,
      })),
      invitations: invitations.map((invite) => ({
        id: invite.id, email: invite.invitedEmail, role: invite.role,
        permissions: this.readPermissions(invite.role, invite.permissions), expiresAt: invite.expiresAt,
        createdAt: invite.createdAt,
      })),
    };
  }

  async invite(workspaceId: string, inviterUserId: string, inviterPermissions: string[], input: Record<string, unknown>) {
    await this.expireInvitations(workspaceId);
    if (typeof input.email !== 'string' || !/^\S+@\S+\.\S+$/.test(input.email.trim())) {
      throw new BadRequestException('Enter a valid invitation email address');
    }
    const email = input.email.trim().toLowerCase();
    if (input.role === 'super_admin' || typeof input.role !== 'string' || !memberRoles.includes(input.role as MemberRole)) {
      throw new BadRequestException('Choose Admin, Manager, Member, or Viewer');
    }
    const role = input.role as MemberRole;
    const permissions = this.parsePermissions(input.permissions, role);
    if (permissions.some((permission) => !inviterPermissions.includes(permission))) {
      throw new ForbiddenException('You cannot grant permissions you do not have');
    }
    const [member] = await this.database.db.select({ userId: workspaceMembers.userId })
      .from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.email, email))).limit(1);
    if (member) throw new ConflictException('That person is already a workspace member');
    const [existing] = await this.database.db.select({ id: workspaceInvitations.id })
      .from(workspaceInvitations).where(and(
        eq(workspaceInvitations.workspaceId, workspaceId),
        eq(workspaceInvitations.invitedEmail, email),
        eq(workspaceInvitations.status, 'Pending'),
      )).limit(1);
    if (existing) throw new ConflictException('A pending invitation already exists for that email');

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const [workspace] = await this.database.db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
    if (!workspace) throw new NotFoundException('Workspace not found');
    const [invitation] = await this.database.db.insert(workspaceInvitations).values({
      workspaceId, invitedEmail: email, role, permissions: JSON.stringify(permissions),
      tokenHash: hashToken(token), inviterUserId, expiresAt,
    }).returning({ id: workspaceInvitations.id, expiresAt: workspaceInvitations.expiresAt });
    const origin = process.env.APP_PUBLIC_URL?.trim() || process.env.FRONTEND_URL?.trim() || process.env.CORS_ORIGIN?.split(',')[0]?.trim() || 'http://localhost:5173';
    const inviteUrl = new URL('/signup', origin);
    inviteUrl.searchParams.set('invite', token);
    let emailSent = true;
    let deliveryError: string | null = null;
    try {
      await this.mail.sendWorkspaceInvitation(email, workspace.name, inviteUrl.toString());
    } catch (error) {
      emailSent = false;
      deliveryError = error instanceof Error ? error.message : 'Invitation email could not be sent';
    }
    return { id: invitation.id, email, role, permissions, expiresAt: invitation.expiresAt, inviteUrl: inviteUrl.toString(), emailSent, deliveryError };
  }

  async accept(inviterToken: unknown, userId: string, emailValue: string, name: string) {
    if (typeof inviterToken !== 'string' || inviterToken.length < 32 || inviterToken.length > 100) {
      throw new BadRequestException('Invitation link is invalid');
    }
    const email = emailValue.trim().toLowerCase();
    if (!email) throw new ForbiddenException('The signed-in account has no verified email address');
    return this.database.db.transaction(async (tx) => {
      const [invite] = await tx.select().from(workspaceInvitations).where(and(
        eq(workspaceInvitations.tokenHash, hashToken(inviterToken)),
        eq(workspaceInvitations.status, 'Pending'),
        gt(workspaceInvitations.expiresAt, new Date()),
      )).limit(1);
      if (!invite) throw new NotFoundException('Invitation is invalid, expired, or already used');
      if (invite.invitedEmail !== email) throw new ForbiddenException('Sign in with the email address this invitation was sent to');
      const permissions = this.readPermissions(invite.role, invite.permissions);
      await tx.insert(workspaceMembers).values({
        userId, workspaceId: invite.workspaceId, email, name, role: invite.role,
        permissions: JSON.stringify(permissions), isDefault: false,
      }).onConflictDoNothing();
      const [joined] = await tx.select({ userId: workspaceMembers.userId }).from(workspaceMembers).where(and(
        eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, invite.workspaceId),
      )).limit(1);
      if (!joined) throw new ConflictException('Could not add this account to the workspace');
      await tx.update(workspaceInvitations).set({ status: 'Accepted', acceptedAt: new Date() }).where(eq(workspaceInvitations.id, invite.id));
      await tx.insert(workspacePreferences).values({ userId, workspaceId: invite.workspaceId })
        .onConflictDoUpdate({ target: workspacePreferences.userId, set: { workspaceId: invite.workspaceId, updatedAt: new Date() } });
      return { accepted: true, workspaceId: invite.workspaceId, role: invite.role };
    });
  }

  async setActiveWorkspace(userId: string, workspaceId: unknown) {
    if (typeof workspaceId !== 'string' || !workspaceId) throw new BadRequestException('workspaceId is required');
    const [membership] = await this.database.db.select({ userId: workspaceMembers.userId }).from(workspaceMembers)
      .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId))).limit(1);
    if (!membership) throw new ForbiddenException('You do not belong to that workspace');
    await this.database.db.insert(workspacePreferences).values({ userId, workspaceId })
      .onConflictDoUpdate({ target: workspacePreferences.userId, set: { workspaceId, updatedAt: new Date() } });
    return { workspaceId };
  }

  async updateMember(workspaceId: string, userId: string, actorUserId: string, actorPermissions: string[], input: Record<string, unknown>) {
    if (userId === actorUserId) throw new BadRequestException('You cannot change your own workspace access');
    if (input.role === 'super_admin' || typeof input.role !== 'string' || !memberRoles.includes(input.role as MemberRole)) {
      throw new BadRequestException('Choose Admin, Manager, Member, or Viewer');
    }
    const role = input.role as MemberRole;
    const permissions = this.parsePermissions(input.permissions, role);
    if (permissions.some((permission) => !actorPermissions.includes(permission))) {
      throw new ForbiddenException('You cannot grant permissions you do not have');
    }
    const [target] = await this.database.db.select().from(workspaceMembers).where(and(
      eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId),
    )).limit(1);
    if (!target) throw new NotFoundException('Workspace member not found');
    if (target.role === 'super_admin') throw new ForbiddenException('The workspace super-admin cannot be changed');
    const [updated] = await this.database.db.update(workspaceMembers).set({ role, permissions: JSON.stringify(permissions) })
      .where(and(eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId))).returning();
    return { userId: updated.userId, email: updated.email, name: updated.name, role: updated.role, permissions };
  }

  async removeMember(workspaceId: string, userId: string, actorUserId: string) {
    if (userId === actorUserId) throw new BadRequestException('You cannot remove yourself from the workspace');
    const [member] = await this.database.db.select().from(workspaceMembers).where(and(
      eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId),
    )).limit(1);
    if (!member) throw new NotFoundException('Workspace member not found');
    if (member.role === 'super_admin') throw new ForbiddenException('The workspace super-admin cannot be removed');
    await this.database.db.delete(workspaceMembers).where(and(
      eq(workspaceMembers.userId, userId), eq(workspaceMembers.workspaceId, workspaceId),
    ));
    return { removed: true, userId };
  }

  async cancelInvitation(workspaceId: string, invitationId: string) {
    const [invite] = await this.database.db.update(workspaceInvitations).set({ status: 'Cancelled' })
      .where(and(eq(workspaceInvitations.id, invitationId), eq(workspaceInvitations.workspaceId, workspaceId), eq(workspaceInvitations.status, 'Pending')))
      .returning({ id: workspaceInvitations.id });
    if (!invite) throw new NotFoundException('Pending invitation not found');
    return { cancelled: true, id: invite.id };
  }

  private parsePermissions(input: unknown, role: MemberRole): PermissionKey[] {
    const values = input === undefined ? rolePermissions[role] : input;
    if (!Array.isArray(values) || values.some((value) => typeof value !== 'string' || !permissionKeys.includes(value as PermissionKey))) {
      throw new BadRequestException('permissions must contain supported permission keys');
    }
    const normalized = new Set(values as PermissionKey[]);
    const pairs: [PermissionKey, PermissionKey][] = [
      ['contacts:read', 'contacts:write'], ['audiences:read', 'audiences:write'],
      ['campaigns:read', 'campaigns:write'], ['templates:read', 'templates:write'],
      ['categories:read', 'categories:write'], ['files:read', 'files:write'],
      ['settings:read', 'settings:manage'], ['integrations:read', 'integrations:manage'],
    ];
    for (const [read, write] of pairs) if (normalized.has(write)) normalized.add(read);
    if (normalized.has('team:manage')) normalized.add('settings:read');
    return [...normalized];
  }

  private readPermissions(role: string, value: string): string[] {
    if (role === 'super_admin') return [...rolePermissions.super_admin];
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string' && permissionKeys.includes(item as PermissionKey))) return parsed;
    } catch { /* Fall back to preset role permissions for older records. */ }
    return rolePermissions[(role in rolePermissions ? role : 'member') as MemberRole];
  }

  private expireInvitations(workspaceId: string) {
    return this.database.db.update(workspaceInvitations).set({ status: 'Expired' }).where(and(
      eq(workspaceInvitations.workspaceId, workspaceId),
      eq(workspaceInvitations.status, 'Pending'),
      lt(workspaceInvitations.expiresAt, new Date()),
    ));
  }
}
