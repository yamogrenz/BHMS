import { SimpleChange, computed, signal } from '@angular/core';
import { credentialIdentity, sameCredentials, sessionInputChanges } from './session-identity';
const jwt = (sid: string, exp: number) => 'h.' + btoa(JSON.stringify({ sid, sub: 42, role: 'owner', exp })) + '.s';
describe('Session identity across access token rotation', () => {
  it('preserves identity across renewal but separates logins and logout', () => {
    expect(sameCredentials(jwt('one', 1), jwt('one', 2))).toBe(true);
    expect(sameCredentials(jwt('one', 1), jwt('two', 2))).toBe(false);
    expect(sameCredentials(jwt('one', 1), '')).toBe(false);
    expect(sameCredentials('test-one', 'test-two')).toBe(false);
  });
  it('keeps record inputs while removing harmless credential input changes', () => {
    const user = { id: 42, role: 'owner' }, record = new SimpleChange(null, { id: 1 }, false);
    const changes = { token: new SimpleChange(jwt('one', 1), jwt('one', 2), false), user: new SimpleChange(user, { ...user }, false), record };
    expect(sessionInputChanges(changes, jwt('one', 2), user)).toEqual({ record });
    expect(changes.token).toBeDefined();
    expect(sessionInputChanges(changes, jwt('two', 2), user)).toBe(changes);
    expect(sessionInputChanges(changes, jwt('one', 2), { ...user, role: 'admin' })).toBe(changes);
  });
  it('does not invalidate computed consumers during renewal', () => {
    const token = signal(jwt('one', 1)), identity = computed(() => credentialIdentity(token())), consumer = vi.fn(() => identity());
    const value = computed(consumer); value(); token.set(jwt('one', 2)); value();
    expect(consumer).toHaveBeenCalledTimes(1);
    token.set(jwt('two', 2)); value(); expect(consumer).toHaveBeenCalledTimes(2);
  });
});
