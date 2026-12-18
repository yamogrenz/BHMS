import { RecordActivityService } from './record-activity.service';
import type { DashboardAlert } from '../components/dashboard-toolbar/dashboard-toolbar.component';
describe('Tenant billing notification badges', () => {
  const key = 'bhms:tenant:99293:activity-v1';
  let activity: RecordActivityService;
  const rent: DashboardAlert = {
    id: 10,
    message: 'Rent due today',
    createdAt: '2026-10-31T04:00:00Z',
    tab: 'payments',
    read: false,
    target: { type: 'rent_due', recordId: 11, rentMonth: '2026-10' },
  };
  const utility: DashboardAlert = {
    id: 12,
    message: 'New electricity & water bill',
    createdAt: '2026-10-31T04:00:00Z',
    tab: 'payments',
    read: false,
    target: { type: 'utility_bill', recordId: 21 },
  };
  beforeEach(() => {
    localStorage.removeItem(key);
    activity = new RecordActivityService();
    activity.restore('tenant:99293');
  });
  afterEach(() => localStorage.removeItem(key));
  it('counts rent and new utility bills, highlights utility charges, and acknowledges the sidebar independently', () => {
    activity.applyRemote([rent, utility], () => {});
    expect(activity.sidebarCount('payments')).toBe(2);
    expect(activity.isNew('utility_bill', 21)).toBe(true);
    activity.seeTab('payments');
    expect(activity.sidebarCount('payments')).toBe(0);
    expect(activity.alerts().filter((alert) => !alert.read)).toHaveLength(2);
  });
  it('sends read receipts for both durable billing notification types to the server', () => {
    const read = vi.fn();
    activity.applyRemote([rent, utility], read);
    activity.read([10, 12]);
    expect(read).toHaveBeenCalledWith([10, 12]);
    expect(activity.sidebarCount('payments')).toBe(0);
  });
  it('replaces a local rent reminder with its server counterpart without duplicate counts', () => {
    activity.add(
      'Rent due today',
      { type: 'rent_due', recordId: 11, rentMonth: '2026-10' },
      'payments',
    );
    activity.applyRemote([rent, utility], () => {});
    expect(activity.alerts()).toHaveLength(2);
    activity.add(
      'Rent is due today again',
      { type: 'rent_due', recordId: 11, rentMonth: '2026-10' },
      'payments',
    );
    expect(activity.alerts()).toHaveLength(2);
    activity.applyRemote(
      [
        { ...rent, read: true },
        { ...utility, read: true },
      ],
      () => {},
    );
    expect(activity.sidebarCount('payments')).toBe(0);
  });
  it('preserves a fallback reminder identity across polls and restores utility highlights from the server after reload', () => {
    activity.applyRemote([utility], () => {});
    activity.add(
      'Another rent reminder',
      { type: 'rent_due', recordId: 15, rentMonth: '2026-11' },
      'payments',
    );
    const id = activity.alerts().find((alert) => alert.target?.type === 'rent_due')!.id;
    activity.applyRemote([utility], () => {});
    expect(activity.alerts().find((alert) => alert.target?.type === 'rent_due')!.id).toBe(id);
    const restored = new RecordActivityService();
    restored.restore('tenant:99293');
    expect(localStorage.getItem(key) ?? '').not.toContain(utility.message);
    expect(restored.isNew('utility_bill', 21)).toBe(false);
    const read = vi.fn();
    restored.applyRemote([utility], read);
    expect(restored.isNew('utility_bill', 21)).toBe(true);
    restored.open('utility_bill', 21);
    expect(read).toHaveBeenCalledWith([utility.id]);
    expect(restored.isNew('utility_bill', 21)).toBe(false);
  });
});
