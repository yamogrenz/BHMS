import { RecordActivityService, ActivityKind } from './record-activity.service';

describe('Account-scoped record activity', () => {
  const key = 'bhms:owner:98765:activity-v1', otherKey = 'bhms:owner:98766:activity-v1';
  let activity: RecordActivityService;
  const record = (id: number | string) => ({ id, status: 'pending', tenant_name: 'Maria', room_number: '101', boarding_house_name: 'Main', submitted_by_role: 'tenant', amount: 1500 });
  beforeEach(() => {
    localStorage.removeItem(key); localStorage.removeItem(otherKey);
    activity = new RecordActivityService(); activity.restore('owner:98765');
  });
  afterEach(() => { vi.restoreAllMocks(); localStorage.removeItem(key); localStorage.removeItem(otherKey); });

  it.each<ActivityKind>(['booking', 'visit', 'payment', 'lease'])('baselines historical %s records and highlights subsequent arrivals until opened', kind => {
    activity.observe(kind, [record(1)]); expect(activity.alerts()).toEqual([]);
    activity.observe(kind, [record(1), record(2)]);
    expect(activity.isNew(kind, 1)).toBe(false); expect(activity.isNew(kind, 2)).toBe(true);
    expect(activity.alerts()).toHaveLength(1); expect(activity.alerts()[0].message).toContain('Maria');
    activity.open(kind, 2);
    expect(activity.isNew(kind, 2)).toBe(false); expect(activity.alerts()).toHaveLength(1); expect(activity.alerts()[0].read).toBe(true);
  });
  it('preserves history, read flags and new arrivals while away across reloads', () => {
    activity.observe('booking', []); activity.observe('booking', [record(1), record(2)]); activity.open('booking', 1);
    const restored = new RecordActivityService(); restored.restore('owner:98765');
    expect(restored.alerts()).toEqual(activity.alerts()); expect(restored.isNew('booking', 2)).toBe(true);
    restored.observe('booking', [record(1), record(2), record(3)]);
    expect(restored.alerts()).toHaveLength(3); expect(restored.isNew('booking', 3)).toBe(true);
    restored.restore('owner:98765'); expect(restored.alerts()).toHaveLength(3);
  });
  it('keeps account histories isolated and restores them on return', () => {
    activity.observe('visit', []); activity.observe('visit', [record(1)]);
    activity.restore('owner:98766'); expect(activity.alerts()).toEqual([]);
    activity.observe('visit', [record(1)]); expect(activity.alerts()).toEqual([]);
    activity.restore('owner:98765'); expect(activity.isNew('visit', 1)).toBe(true);
  });
  it('does not duplicate refreshed, temporarily missing, or string-typed record IDs', () => {
    activity.observe('lease', []); activity.observe('lease', [record('2'), record(2)]); activity.observe('lease', []);
    activity.observe('lease', [record(2)]); expect(activity.alerts()).toHaveLength(1);
  });
  it('keeps other records unread and retains all history after marking everything read', () => {
    activity.observe('booking', []); activity.observe('visit', []);
    activity.observe('booking', [record(1)]); activity.observe('visit', [record(1)]);
    activity.open('booking', 1); expect(activity.isNew('visit', 1)).toBe(true);
    activity.read(activity.alerts().map(alert => alert.id));
    expect(activity.alerts()).toHaveLength(2); expect(activity.alerts().every(alert => alert.read)).toBe(true);
  });
  it('excludes owner-generated lease bookings, non-tenant and sandbox payment records', () => {
    activity.observe('booking', []); activity.observe('payment', []);
    activity.observe('booking', [{ ...record(1), booking_reference: 'LS-123', status: 'confirmed' }]);
    activity.observe('payment', ['owner', 'admin', null].map((role, i) => ({ ...record(i + 1), submitted_by_role: role })));
    activity.observe('payment', [{ ...record(4), gateway_livemode: false }]); expect(activity.alerts()).toEqual([]);
  });
  it('adds one verified payment update and marks both its checkout and receipt notifications read on open', () => {
    activity.observe('payment', []);
    const payment = { ...record(1), payment_status: 'pending', payment_provider: 'paymongo', gateway_livemode: true };
    activity.observe('payment', [payment]); activity.observe('payment', [{ ...payment, payment_status: 'paid' }]);
    activity.observe('payment', [{ ...payment, payment_status: 'paid' }]);
    expect(activity.alerts()).toHaveLength(2); expect(activity.alerts()[0].message).toContain('verified');
    activity.open('payment', 1); expect(activity.alerts().every(alert => alert.read)).toBe(true);
  });
  it('caps saved history at the latest 100 notifications without re-alerting older known records', () => {
    activity.observe('booking', []); const records = Array.from({ length: 105 }, (_, i) => record(i + 1));
    activity.observe('booking', records); expect(activity.alerts()).toHaveLength(100);
    activity.observe('booking', records); expect(activity.alerts()).toHaveLength(100);
    const restored = new RecordActivityService(); restored.restore('owner:98765'); expect(restored.alerts()).toHaveLength(100);
  });
  it('recovers safely from corrupt storage and ignores malformed notifications and IDs', () => {
    localStorage.setItem(otherKey, '{broken'); activity.restore('owner:98766'); expect(activity.alerts()).toEqual([]);
    activity.observe('booking', []); activity.observe('booking', [record('bad'), record(-1)]); expect(activity.alerts()).toEqual([]);
    localStorage.setItem(key, JSON.stringify({ alerts: [null, { id: 2, message: 'Invalid', createdAt: 'not a date' }], known: {} }));
    activity.restore('owner:98765'); expect(activity.alerts()).toEqual([]);
  });
  it('continues in memory when browser storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked'); });
    activity.restore('owner:98766'); activity.observe('visit', []); activity.observe('visit', [record(1)]);
    activity.open('visit', 1); expect(activity.alerts()[0].read).toBe(true);
  });
});
