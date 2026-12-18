import { Injectable, signal } from '@angular/core';
import type { DashboardAlert } from '../components/dashboard-toolbar/dashboard-toolbar.component';

export type ActivityKind =
  'booking' | 'visit' | 'payment' | 'lease' | 'user' | 'property' | 'maintenance' | 'utility_bill' | 'support';
interface ActivityRecord {
  id: number | string;
  status?: string;
  payment_status?: string;
  tenant_name?: string;
  room_number?: string;
  boarding_house_name?: string;
  booking_reference?: string;
  payment_provider?: string;
  gateway_livemode?: boolean | null;
  submitted_by_role?: string | null;
  amount?: number | string;
  full_name?: string;
  name?: string;
  role?: string;
  title?: string;
  property_name?: string;
}
type Known = Record<ActivityKind, Record<string, string> | null>;
const kinds: ActivityKind[] = [
  'booking',
  'visit',
  'payment',
  'lease',
  'user',
  'property',
  'maintenance',
  'utility_bill',
  'support',
];
const empty = (): Known => ({
  booking: null,
  visit: null,
  payment: null,
  lease: null,
  user: null,
  property: null,
  maintenance: null,
  utility_bill: null,
  support: null,
});

// Account-scoped notification/read state with a local fallback and independent sidebar acknowledgement.
@Injectable({ providedIn: 'root' })
export class RecordActivityService {
  readonly alerts = signal<DashboardAlert[]>([]);
  readonly serverBacked = signal(false);
  private remoteRead?: (ids: number[]) => void;
  applyRemote(alerts: DashboardAlert[], read: (ids: number[]) => void): void {
    this.remoteRead = read;
    this.serverBacked.set(true);
    const reminders = this.alerts()
      .filter(
        (alert) =>
          alert.target?.type === 'rent_due' &&
          !alerts.some(
            (remote) =>
              remote.target?.type === 'rent_due' &&
              remote.target.recordId === alert.target?.recordId &&
              remote.target.rentMonth === (alert.target as { rentMonth: string }).rentMonth,
          ),
      )
      .map((alert, index) => ({
        ...alert,
        id: alert.id > Number.MAX_SAFE_INTEGER - 1000 ? alert.id : Number.MAX_SAFE_INTEGER - index,
      }));
    this.alerts.set(
      [...alerts.filter((alert) => this.validAlert(alert)), ...reminders].slice(0, 100),
    );
    this.save();
  }
  disconnectRemote(): void {
    this.serverBacked.set(false);
    this.remoteRead = undefined;
  }

  private readonly sidebarSeen = signal<Record<string, readonly number[]>>({});
  sidebarCount(tab: string): number {
    const seen = new Set(this.sidebarSeen()[tab] || []);
    return this.alerts().filter((alert) => alert.tab === tab && !alert.read && !seen.has(alert.id))
      .length;
  }
  seeTab(tab: string): void {
    const ids = this.alerts()
      .filter((alert) => alert.tab === tab)
      .map((alert) => alert.id);
    const previous = this.sidebarSeen()[tab] || [];
    if (ids.every((id) => previous.includes(id))) return;
    this.sidebarSeen.update((seen) => ({ ...seen, [tab]: ids }));
    this.save();
  }
  // Never carry another account's state across a logout or session expiry.
  clearSession(): void {
    this.disconnectRemote();
    this.key = '';
    this.alerts.set([]);
    this.known = empty();
    this.nextId = 0;
    this.sidebarSeen.set({});
    RecordActivityService.purgeStorage(true);
  }

  static purgeStorage(all = false): void {
    try {
      for (const key of Object.keys(localStorage)) {
        if (!/^bhms:[^:]+:[^:]+:activity-v1$/.test(key)) continue;
        if (!all) {
          try {
            const cached = JSON.parse(localStorage.getItem(key) || 'null');
            if (cached?.version === 2 && cached.alerts?.every((a: DashboardAlert) => !('message' in a))) continue;
          } catch { /* Remove corrupt or old activity data. */ }
        }
        localStorage.removeItem(key);
      }
    } catch { /* Browser storage can be disabled. */ }
  }

  private key = '';
  private known = empty();
  private nextId = 0;

  restore(account: string): void {
    const key = `bhms:${account}:activity-v1`;
    if (key === this.key) return;
    this.disconnectRemote();
    this.key = key;
    this.known = empty();
    this.alerts.set([]);
    this.nextId = 0;
    this.sidebarSeen.set({});
    try {
      const stored = JSON.parse(localStorage.getItem(key) || 'null');
      if (!stored || !Array.isArray(stored.alerts) || !stored.known) return;
      if (stored.sidebarSeen && typeof stored.sidebarSeen === 'object')
        this.sidebarSeen.set(
          Object.fromEntries(
            Object.entries(stored.sidebarSeen)
              .filter(
                ([key, ids]) =>
                  [
                    'bookings',
                    'visits',
                    'payments',
                    'leases',
                    'maintenance',
                    'users',
                    'properties',
                  ].includes(key) &&
                  Array.isArray(ids) &&
                  ids.every((id) => Number.isSafeInteger(id) && id > 0),
              )
              .map(([key, ids]) => [key, (ids as number[]).slice(0, 100)]),
          ),
        );
      const alerts = stored.alerts
        .map((alert: DashboardAlert) => stored.version === 2 ? { ...alert, message: 'Record update' } : alert)
        .filter(
          (alert: DashboardAlert) => this.validAlert(alert) && this.incoming(alert.target?.type),
        )
        .slice(0, 100)
        .map((alert: DashboardAlert) => ({
          ...alert, message: 'Update for ' + (alert.target?.type.replaceAll('_', ' ') || 'your account'),
        }));
      this.alerts.set(alerts);
      this.nextId = Math.max(
        0,
        ...alerts
          .filter((alert: DashboardAlert) => alert.id < Number.MAX_SAFE_INTEGER - 1000)
          .map((alert: DashboardAlert) => alert.id),
      );
      for (const kind of kinds) {
        const records = stored.known[kind];
        if (
          records &&
          typeof records === 'object' &&
          !Array.isArray(records) &&
          Object.entries(records).every(
            ([id, status]) => /^\d+$/.test(id) && typeof status === 'string',
          )
        )
          this.known[kind] = records;
      }
      if (stored.version !== 2 || alerts.length !== stored.alerts.length) this.save();
    } catch {
      /* Blocked or corrupt storage must not prevent dashboard access. */
    }
  }

  observe(kind: ActivityKind, records: readonly ActivityRecord[]): void {
    if (this.serverBacked()) return;
    const previous = this.known[kind],
      known = { ...previous };
    const tenant = this.key.startsWith('bhms:tenant:');
    for (const record of records) {
      if (!Number.isSafeInteger(Number(record.id)) || Number(record.id) <= 0) continue;
      const id = String(record.id),
        status = record.payment_status || record.status || '';
      const old = known[id];
      const incoming = previous !== null && !Object.hasOwn(known, id);
      const verified =
        kind === 'payment' &&
        known[id] === 'pending' &&
        status === 'paid' &&
        !!record.payment_provider;
      known[id] = status;
      if (kind === 'user' || kind === 'property') {
        // The first successful directory load establishes history. Later polls
        // (and persisted snapshots after returning) identify genuinely new activity.
        if (this.key.startsWith('bhms:admin:')) {
          if (kind === 'user' && incoming)
            this.add(
              `New user registered: ${record.full_name || 'New user'}${record.role ? ` (${record.role})` : ''}`,
              { type: kind, recordId: Number(record.id) },
            );
          if (
            kind === 'property' &&
            status === 'pending' &&
            (incoming || (old !== undefined && old !== 'pending'))
          )
            this.add(`New pending property: ${record.name || 'Property'} — ready for review`, {
              type: kind,
              recordId: Number(record.id),
            });
        }
        continue;
      }
      if (kind === 'booking' && record.booking_reference?.startsWith('LS-')) continue;
      if (tenant) {
        const changed = (old !== undefined && old !== status) || incoming;
        const ownerUpdate =
          (changed &&
            (kind === 'booking'
              ? ['confirmed', 'checked_in', 'rejected', 'completed'].includes(status)
              : kind === 'visit'
                ? ['approved', 'declined'].includes(status)
                : kind === 'payment'
                  ? (old === 'pending' || incoming) &&
                    !record.payment_provider &&
                    ['paid', 'failed'].includes(status)
                  : status === 'ended' || (old === 'ended' && status === 'active'))) ||
          (incoming &&
            kind === 'lease' &&
            status === 'active' &&
            record.booking_reference?.startsWith('LS-'));
        if (ownerUpdate && record.gateway_livemode !== false)
          this.add(
            kind === 'lease' && status === 'ended'
              ? 'Your lease ended for ' + (record.room_number || 'your room') + ' at ' + (record.boarding_house_name || 'your property')
              : `Owner update: your ${kind === 'visit' ? 'visit request' : kind} is ${status === 'rejected' ? 'declined' : status.replaceAll('_', ' ')} — Room ${record.room_number || '—'} · ${record.boarding_house_name || 'Property'}`,
            { type: kind, recordId: Number(record.id) },
          );
        continue;
      }
      if (
        (!incoming && !verified) ||
        !this.incoming(kind) ||
        (kind === 'payment' &&
          (record.submitted_by_role !== 'tenant' || record.gateway_livemode === false))
      )
        continue;
      const who = record.tenant_name || 'a tenant',
        room = record.room_number || '—',
        property = record.boarding_house_name || record.property_name || 'Property';
      let message: string;
      if (kind === 'maintenance') {
        message = `New maintenance request from ${who} — ${record.title || 'Room issue'} · Room ${room} · ${property}`;
      } else if (kind === 'payment') {
        const amount = new Intl.NumberFormat('en-PH', {
          style: 'currency',
          currency: 'PHP',
        }).format(Number(record.amount) || 0);
        const action = record.payment_provider
          ? status === 'paid'
            ? 'GCash payment verified from'
            : 'GCash checkout started by'
          : 'New payment from';
        message = `${action} ${who} — ${amount} · Room ${room} · ${property}`;
      } else
        message = `New ${kind === 'visit' ? 'visit request' : kind} ${kind === 'lease' ? 'for' : 'from'} ${who} — Room ${room} · ${property}`;
      this.add(message, { type: kind, recordId: Number(record.id) });
    }
    this.known[kind] = known;
    this.save();
  }

  add(message: string, target?: DashboardAlert['target'], tab?: string): void {
    if (this.serverBacked() && target?.type !== 'rent_due') return;
    if (!this.incoming(target?.type)) return;
    if (
      this.serverBacked() &&
      target?.type === 'rent_due' &&
      this.alerts().some(
        (alert) =>
          alert.id < Number.MAX_SAFE_INTEGER - 1000 &&
          alert.target?.type === 'rent_due' &&
          alert.target.recordId === target.recordId &&
          alert.target.rentMonth === target.rentMonth,
      )
    )
      return;
    const destination = target
      ? {
          booking: 'bookings',
          visit: 'visits',
          payment: 'payments',
          lease: 'leases',
          rent_due: 'payments',
          utility_bill: 'payments',
          user: 'users',
          property: 'properties',
          maintenance: 'maintenance',
          support: 'support',
          room: 'rooms', review: 'reviews', property_team: 'properties',
        }[target.type]
      : tab;
    if (
      target &&
      this.alerts().some(
        (alert) =>
          alert.message === message &&
          alert.target?.type === target.type &&
          alert.target.recordId === target.recordId &&
          (target.type !== 'rent_due' ||
            (alert.target.type === 'rent_due' && alert.target.rentMonth === target.rentMonth)),
      )
    )
      return;
    this.alerts.update((alerts) =>
      [
        {
          id: this.serverBacked()
            ? Number.MAX_SAFE_INTEGER -
              alerts.filter((alert) => alert.target?.type === 'rent_due').length
            : ++this.nextId,
          message,
          target,
          tab: destination,
          createdAt: new Date().toISOString(),
          read: false,
        },
        ...alerts,
      ].slice(0, 100),
    );
    this.save();
  }
  isNew(kind: ActivityKind, id: number): boolean {
    return this.alerts().some(
      (alert) => !alert.read && alert.target?.type === kind && alert.target.recordId === id,
    );
  }
  open(kind: ActivityKind, id: number): void {
    this.read(
      this.alerts()
        .filter((alert) => alert.target?.type === kind && alert.target.recordId === id)
        .map((alert) => alert.id),
    );
  }
  read(ids: readonly number[]): void {
    this.remoteRead?.(
      ids.filter((id) =>
        this.alerts().some((alert) => alert.id === id && id < Number.MAX_SAFE_INTEGER - 1000),
      ) as number[],
    );
    const selected = new Set(ids);
    if (!this.alerts().some((alert) => selected.has(alert.id) && !alert.read)) return;
    this.alerts.update((alerts) =>
      alerts.map((alert) => (selected.has(alert.id) ? { ...alert, read: true } : alert)),
    );
    this.save();
  }
  private save(): void {
    try {
      if (this.key)
        localStorage.setItem(
          this.key,
          JSON.stringify({
            // Server notifications are reloaded after authentication. Only
            // anonymous navigation markers are useful for offline fallback.
            version: 2,
            alerts: this.serverBacked() ? [] : this.alerts().map(({ id, createdAt, read, target, tab }) => ({
              id, createdAt, read, tab,
              target: target && { type: target.type, recordId: target.recordId,
                ...(target.type === 'rent_due' ? { rentMonth: target.rentMonth } : {}) },
            })),
            known: this.known,
            sidebarSeen: this.sidebarSeen(),
          }),
        );
    } catch {
      /* Continue in memory if storage is unavailable or full. */
    }
  }
  private incoming(kind?: string): boolean {
    if(kind==='support')return true;
    if (this.key.startsWith('bhms:admin:')) return kind === 'user' || kind === 'property';
    // Owner lease changes from managers arrive through applyRemote with attribution.
    if (this.key.startsWith('bhms:owner:'))
      return !!kind && ['booking', 'visit', 'payment', 'maintenance', 'room', 'review'].includes(kind);
    return (
      !this.key.startsWith('bhms:tenant:') ||
      (!!kind &&
        [
          'booking',
          'visit',
          'payment',
          'lease',
          'rent_due',
          'maintenance',
          'utility_bill',
        ].includes(kind))
    );
  }
  private validAlert(alert: DashboardAlert): boolean {
    if (
      !alert ||
      !Number.isSafeInteger(alert.id) ||
      alert.id <= 0 ||
      typeof alert.message !== 'string' ||
      alert.message.length > 2000 ||
      typeof alert.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(alert.createdAt)) ||
      (alert.read !== undefined && typeof alert.read !== 'boolean')
    )
      return false;
    return (
      !alert.target ||
      ([...kinds, 'rent_due', 'property_team', 'room', 'review'].includes(alert.target.type) &&
        Number.isSafeInteger(alert.target.recordId) &&
        alert.target.recordId > 0 &&
        (alert.target.type !== 'rent_due' || /^\d{4}-\d{2}$/.test(alert.target.rentMonth)))
    );
  }
}
