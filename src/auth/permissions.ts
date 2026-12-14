export const permissionKeys = [
  'contacts:read', 'contacts:write',
  'audiences:read', 'audiences:write',
  'campaigns:read', 'campaigns:write',
  'templates:read', 'templates:write',
  'categories:read', 'categories:write',
  'files:read', 'files:write',
  'reports:read', 'audit:read',
  'settings:read', 'settings:manage',
  'integrations:read', 'integrations:manage',
  'team:manage',
] as const;

export type PermissionKey = (typeof permissionKeys)[number];
export const memberRoles = ['super_admin', 'admin', 'manager', 'member', 'viewer'] as const;
export type MemberRole = (typeof memberRoles)[number];

export const rolePermissions: Record<MemberRole, PermissionKey[]> = {
  super_admin: [...permissionKeys],
  admin: [...permissionKeys],
  manager: [
    'contacts:read', 'contacts:write', 'audiences:read', 'audiences:write',
    'campaigns:read', 'campaigns:write', 'templates:read', 'templates:write',
    'categories:read', 'categories:write', 'files:read', 'files:write',
    'reports:read', 'audit:read',
  ],
  member: ['contacts:read', 'contacts:write', 'audiences:read', 'audiences:write', 'campaigns:read'],
  viewer: [
    'contacts:read', 'audiences:read', 'campaigns:read', 'templates:read',
    'categories:read', 'files:read', 'reports:read', 'audit:read', 'settings:read',
  ],
};
