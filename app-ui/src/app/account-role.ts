import type { Role, User } from './models';

// A display label, never a replacement for role or delegated permission checks.
export function accountRole(user: User): Role | 'manager' {
  if (user.role !== 'owner') return user.role;
  return user.account_type === 'manager' || user.onboarding_profile?.applicantType === 'manager'
    ? 'manager' : 'owner';
}
