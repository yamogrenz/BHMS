import type { SimpleChanges } from '@angular/core';

// UI identity only. Authorization always belongs to the server and interceptor.
export function credentialIdentity(token: string): string {
  if (!token) return '';
  try {
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof claims.sid === 'string' && claims.sid)
      return JSON.stringify([claims.sid, claims.sub, claims.role]);
  } catch { /* Synthetic and legacy tokens retain exact comparison. */ }
  return token;
}
export function sameCredentials(previous: string, current: string): boolean {
  return !!previous && !!current && credentialIdentity(previous) === credentialIdentity(current);
}
export function sessionInputChanges(changes: SimpleChanges | undefined, token: string, user?: { id: number; role: string }): SimpleChanges | undefined {
  if (!changes) return changes;
  const previousUser = changes['user']?.previousValue;
  const sameUser = !changes['user'] || !!previousUser && previousUser.id === user?.id && previousUser.role === user?.role;
  const sameToken = !changes['token'] || sameCredentials(changes['token'].previousValue, token);
  if (!sameUser || !sameToken) return changes;
  const remaining = { ...changes };
  delete remaining['token']; delete remaining['user'];
  return remaining;
}
