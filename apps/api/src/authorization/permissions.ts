import type { TenantRole } from '../generated/prisma/enums.js';

/**
 * What each role may do. Code checks permissions, never role names. Ownership alone grants no
 * clinical access; a solo doctor holds both roles. See docs/decisions/0006.
 */
const ROLE_PERMISSIONS = {
  TENANT_OWNER: ['tenant.manage', 'member.manage', 'audit.read'],
  DOCTOR: [
    'patient.read',
    'patient.write',
    'clinical.read',
    'clinical.write',
    'prescription.draft',
    'prescription.finalize',
    'prescription.void',
  ],
} as const satisfies Record<TenantRole, readonly string[]>;

export type Permission = (typeof ROLE_PERMISSIONS)[TenantRole][number];

export function hasPermission(roles: readonly TenantRole[], permission: Permission): boolean {
  return roles.some((role) => (ROLE_PERMISSIONS[role] as readonly string[]).includes(permission));
}
