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

  it.each<ActivityKind>(['booking', 'visit', 'payment', 'maintenance'])('baselines historical %s records and highlights subsequent arrivals until opened', kind => {
    activity.observe(kind, [record(1)]); expect(activity.alerts()).toEqual([]);
    activity.observe(kind, [record(1), record(2)]);
    expect(activity.isNew(kind, 1)).toBe(false); expect(activity.isNew(kind, 2)).toBe(true);
    expect(activity.alerts()).toHaveLength(1); expect(activity.alerts()[0].message).toContain('Maria');
    activity.open(kind, 2);
    expect(activity.isNew(kind, 2)).toBe(false); expect(activity.alerts()).toHaveLength(1); expect(activity.alerts()[0].read).toBe(true);
  });

  it('routes incoming maintenance once, preserves it across reloads, and ignores owner status updates', () => {
    const request={id:41,status:'pending',title:'Leaking tap',tenant_name:'Maria',room_number:'101',property_name:'Garden House'};
    activity.observe('maintenance',[]); activity.observe('maintenance',[request]);
    expect(activity.alerts()[0].target).toEqual({type:'maintenance',recordId:41});
    expect(activity.alerts()[0].tab).toBe('maintenance');
    expect(activity.alerts()[0].message).toContain('Leaking tap');
    expect(activity.alerts()[0].message).toContain('Garden House');
    activity.observe('maintenance',[{...request,status:'resolved'}]);
    expect(activity.alerts()).toHaveLength(1);
    const restored=new RecordActivityService(); restored.restore('owner:98765');
    expect(restored.isNew('maintenance',41)).toBe(true);
    restored.open('maintenance',41);
    expect(restored.alerts()[0].read).toBe(true);
    restored.observe('maintenance',[request]); expect(restored.alerts()).toHaveLength(1);
  });
  it('does not add maintenance self-action alerts to tenant accounts', () => {
    const tenantKey='bhms:tenant:98765:activity-v1'; localStorage.removeItem(tenantKey);
    try {
      activity.restore('tenant:98765'); activity.observe('maintenance',[]);
      activity.observe('maintenance',[{...record(1),title:'Broken light'}]);
      activity.observe('maintenance',[{...record(1),status:'cancelled'}]);
      expect(activity.alerts()).toEqual([]);
    } finally { localStorage.removeItem(tenantKey); }
  });
  it('preserves history, read flags and new arrivals while away across reloads', () => {
    activity.observe('booking', []); activity.observe('booking', [record(1), record(2)]); activity.open('booking', 1);
    const restored = new RecordActivityService(); restored.restore('owner:98765');
    expect(restored.alerts().map(({ id, target, read }) => ({ id, target, read }))).toEqual(activity.alerts().map(({ id, target, read }) => ({ id, target, read }))); expect(restored.isNew('booking', 2)).toBe(true);
    restored.observe('booking', [record(1), record(2), record(3)]);
    expect(restored.alerts()).toHaveLength(3); expect(restored.isNew('booking', 3)).toBe(true);
    restored.restore('owner:98765'); expect(restored.alerts()).toHaveLength(3);
  });
  it('keeps alert text in memory and removes private history on sign-out', () => {
    activity.observe('payment', []);
    activity.observe('payment', [record(2)]);
    expect(activity.alerts()[0].message).toContain('Maria');
    expect(localStorage.getItem(key)).not.toMatch(/Maria|Main|1,500|message/);
    activity.applyRemote([{ id: 17, message: 'Manager ended a lease for Maria', target: { type: 'lease', recordId: 1 }, createdAt: new Date().toISOString() }], () => {});
    expect(activity.alerts()[0].message).toContain('Manager ended');
    expect(localStorage.getItem(key)).not.toContain('Maria');
    activity.clearSession();
    expect(localStorage.getItem(key)).toBeNull();
    expect(activity.alerts()).toEqual([]);
    expect(activity.serverBacked()).toBe(false);
  });
  it('purges legacy text for all accounts without touching unrelated preferences', () => {
    localStorage.setItem(key, JSON.stringify({ alerts: [{ message: 'old text' }] }));
    localStorage.setItem(otherKey, '{broken');
    localStorage.setItem('theme', 'light');
    RecordActivityService.purgeStorage();
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(otherKey)).toBeNull();
    expect(localStorage.getItem('theme')).toBe('light');
    localStorage.removeItem('theme');
  });
  it('keeps account histories isolated and restores them on return', () => {
    activity.observe('visit', []); activity.observe('visit', [record(1)]);
    activity.restore('owner:98766'); expect(activity.alerts()).toEqual([]);
    activity.observe('visit', [record(1)]); expect(activity.alerts()).toEqual([]);
    activity.restore('owner:98765'); expect(activity.isNew('visit', 1)).toBe(true);
  });
  it('does not duplicate refreshed, temporarily missing, or string-typed record IDs', () => {
    activity.observe('booking', []); activity.observe('booking', [record('2'), record(2)]); activity.observe('booking', []);
    activity.observe('booking', [record(2)]); expect(activity.alerts()).toHaveLength(1);
  });
  it('never labels owner-created leases or local action feedback as incoming tenant activity', () => {
    activity.observe('lease', []);
    activity.observe('lease', [{...record(1),booking_reference:'LS-OWNER',status:'active'},{...record(2),booking_reference:'BK-ACCEPTED',status:'active'}]);
    activity.add('Lease added successfully.',{type:'lease',recordId:1},'leases');
    activity.add('Room added successfully.',undefined,'rooms');
    expect(activity.alerts()).toEqual([]); expect(activity.isNew('lease',1)).toBe(false);
  });
  it('removes old owner-action and lease alerts on restore without clearing incoming tenant history or read flags', () => {
    const target = (type: 'lease'|'booking'|'visit'|'payment',recordId:number) => ({type,recordId});
    const alerts = [
      {id:1,message:'New lease for Maria',target:target('lease',1)},
      {id:2,message:'Room added.',tab:'rooms'},
      {id:3,message:'New booking from Maria',target:target('booking',2),read:false},
      {id:4,message:'New visit request from Maria',target:target('visit',3),read:true},
      {id:5,message:'New payment from Maria',target:target('payment',4),read:false},
    ].map(alert=>({...alert,createdAt:'2026-10-25T12:00:00Z'}));
    localStorage.setItem(otherKey,JSON.stringify({alerts,known:{booking:{'2':'pending'}}}));
    activity.restore('owner:98766');
    expect(activity.alerts().map(alert=>alert.id)).toEqual([3,4,5]); expect(activity.alerts()[1].read).toBe(true);
    expect(localStorage.getItem(otherKey)).not.toContain('Maria');
    expect(JSON.parse(localStorage.getItem(otherKey)!).alerts.map((a: {id:number}) => a.id)).toEqual([3,4,5]);
    activity.observe('booking',[record(2)]); expect(activity.alerts()).toHaveLength(3);
  });
  it('preserves tenant lease and payment-reminder notifications', () => {
    const tenantKey='bhms:tenant:98765:activity-v1'; localStorage.removeItem(tenantKey);
    try {
      activity.restore('tenant:98765');activity.observe('lease',[]);activity.observe('lease',[{...record(1),status:'active',booking_reference:'LS-OWNER'}]);
      activity.add('Rent due soon.',{type:'rent_due',recordId:1,rentMonth:'2026-10'},'payments');
      expect(activity.alerts()).toHaveLength(2);
      const restored=new RecordActivityService();restored.restore('tenant:98765');expect(restored.alerts().map(({ id, target, read }) => ({ id, target, read }))).toEqual(activity.alerts().map(({ id, target, read }) => ({ id, target, read })));
    } finally {localStorage.removeItem(tenantKey);}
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

describe('Tenant incoming owner updates', () => {
  const key='bhms:tenant:88771:activity-v1';let activity:RecordActivityService;
  const booking={id:1,status:'pending',room_number:'103',boarding_house_name:'Main'};
  beforeEach(()=>{localStorage.removeItem(key);activity=new RecordActivityService();activity.restore('tenant:88771');});
  afterEach(()=>localStorage.removeItem(key));
  it('does not notify tenants about their own submissions, cancellations, deletions or edit confirmations',()=>{
    activity.observe('booking',[]);activity.observe('booking',[booking]);activity.observe('booking',[{...booking,status:'cancelled'}]);activity.observe('booking',[]);
    activity.observe('visit',[]);activity.observe('visit',[booking]);activity.observe('visit',[{...booking,status:'cancelled'}]);
    activity.add('Booking cancelled.',undefined,'bookings');activity.add('Request deleted.',undefined,'visits');
    expect(activity.alerts()).toEqual([]);
  });
  it.each(['confirmed','rejected','checked_in','completed'])('retains record-specific owner booking decisions: %s',status=>{
    activity.observe('booking',[booking]);activity.observe('booking',[{...booking,status}]);
    expect(activity.alerts()).toHaveLength(1);expect(activity.alerts()[0].target).toEqual({type:'booking',recordId:1});expect(activity.alerts()[0].message).toContain('Owner update');
    activity.observe('booking',[{...booking,status}]);expect(activity.alerts()).toHaveLength(1);
    const restored=new RecordActivityService();restored.restore('tenant:88771');expect(restored.alerts().map(({ id, target, read }) => ({ id, target, read }))).toEqual(activity.alerts().map(({ id, target, read }) => ({ id, target, read })));
  });
  it('notifies approved and declined visits, not tenant cancellations',()=>{
    activity.observe('visit',[booking,{...booking,id:2},{...booking,id:3}]);
    activity.observe('visit',[{...booking,status:'approved'},{...booking,id:2,status:'declined'},{...booking,id:3,status:'cancelled'}]);
    expect(activity.alerts().map(alert=>alert.target?.recordId).sort()).toEqual([1,2]);
  });
  it('does not miss owner decisions made before the tenant next polls the request',()=>{
    activity.observe('booking',[]);activity.observe('visit',[]);
    activity.observe('booking',[{...booking,status:'confirmed'},{...booking,id:2,status:'cancelled'},{...booking,id:3}]);
    activity.observe('visit',[{...booking,status:'approved'}]);
    expect(activity.alerts().map(alert=>alert.target?.type).sort()).toEqual(['booking','visit']);
  });
  it('notifies owner verification and receipt records, not self-submitted transfers or sandbox payments',()=>{
    const payment={...booking,payment_status:'pending',submitted_by_role:'tenant'};
    activity.observe('payment',[]);activity.observe('payment',[payment]);expect(activity.alerts()).toEqual([]);
    activity.observe('payment',[{...payment,payment_status:'paid'}]);expect(activity.alerts()).toHaveLength(1);
    activity.observe('payment',[{...payment,payment_status:'paid'},{...payment,id:2,payment_status:'paid',submitted_by_role:'owner'},{...payment,id:3,payment_status:'paid',submitted_by_role:'owner',gateway_livemode:false}]);
    expect(activity.alerts()).toHaveLength(2);
  });
  it('notifies owner-created leases and ending/reactivation, but not the tenant claiming an invitation',()=>{
    activity.observe('lease',[{...booking,status:'pending_verification'}]);activity.observe('lease',[{...booking,status:'active'}]);expect(activity.alerts()).toEqual([]);
    activity.observe('lease',[{...booking,status:'active'},{...booking,id:2,status:'active',booking_reference:'LS-MANUAL'}]);expect(activity.alerts()).toHaveLength(1);
    activity.observe('lease',[{...booking,status:'ended'}]);expect(activity.alerts()).toHaveLength(2);
    activity.observe('lease',[{...booking,status:'active'}]);expect(activity.alerts()).toHaveLength(3);
  });
  it('does not duplicate an owner-entered lease as a new booking notification',()=>{
    activity.observe('booking',[]);activity.observe('lease',[]);
    const manual={...booking,status:'active',booking_reference:'LS-OWNER'};
    activity.observe('booking',[{...manual,status:'confirmed'}]);activity.observe('lease',[manual]);
    expect(activity.alerts()).toHaveLength(1);expect(activity.alerts()[0].target?.type).toBe('lease');
  });
  it('removes unattributed legacy self-action messages while preserving targeted owner updates and their read flags',()=>{
    localStorage.setItem(key,JSON.stringify({known:{},alerts:[
      {id:1,message:'A booking status was updated.',tab:'bookings',createdAt:'2026-10-25T12:00:00Z'},
      {id:2,message:'Owner approved your booking',target:{type:'booking',recordId:1},createdAt:'2026-10-25T12:00:00Z',read:true},
    ]}));
    const restored=new RecordActivityService();restored.restore('tenant:88771');expect(restored.alerts().map(alert=>alert.id)).toEqual([2]);expect(restored.alerts()[0].read).toBe(true);
  });
});
