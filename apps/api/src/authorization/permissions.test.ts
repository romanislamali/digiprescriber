import { describe, expect, it } from 'vitest';
import { hasPermission, type Permission } from './permissions.js';

const clinical: Permission[] = [
  'patient.read',
  'patient.write',
  'clinical.read',
  'clinical.write',
  'prescription.draft',
  'prescription.finalize',
  'prescription.void',
];
const administrative: Permission[] = ['tenant.manage', 'member.manage', 'audit.read'];

describe('hasPermission', () => {
  it.each(clinical)('%s belongs to doctors, not to owners', (permission) => {
    expect(hasPermission(['DOCTOR'], permission)).toBe(true);
    expect(hasPermission(['TENANT_OWNER'], permission)).toBe(false);
  });

  it.each(administrative)('%s belongs to owners, not to doctors', (permission) => {
    expect(hasPermission(['TENANT_OWNER'], permission)).toBe(true);
    expect(hasPermission(['DOCTOR'], permission)).toBe(false);
  });

  it('combines roles and grants nothing without one', () => {
    expect(hasPermission(['TENANT_OWNER', 'DOCTOR'], 'patient.read')).toBe(true);
    expect(hasPermission([], 'patient.read')).toBe(false);
  });
});
