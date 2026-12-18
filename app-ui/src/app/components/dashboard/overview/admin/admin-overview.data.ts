import { accountRole } from '../../../../account-role';
import { User } from '../../../../models';

export interface OverviewProperty {
  id: number; name: string; status: string; barangay: string; municipality: string; province: string;
  owner_name?: string; owner_profile_image?:string|null; created_at?: string;
}
export interface OverviewBooking { status: string; }
export type OverviewSource = 'users' | 'properties';
export type OverviewSources = Record<OverviewSource, 'loading' | 'ready' | 'error'>;
export interface OverviewStatus { key: string; label: string; count: number; percent: number; color: string; }
const day = 86_400_000;
const manilaDay = (date: Date) => new Date(date.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
const timestamp = (value?: string) => value ? Date.parse(value) : NaN;
const colors = { tenants: '#16877e', owners: '#7964c4', managers: '#3575c6', properties: '#d2932e' };

function statusCounts(records: readonly { status: string }[], definitions: readonly [string, string, string][]): OverviewStatus[] {
  const known = new Set(definitions.map(([key]) => key));
  const groups = definitions.map(([key, label, color]) => ({ key, label, color, count: records.filter(record => record.status === key).length }));
  const other = records.filter(record => !known.has(record.status)).length;
  if (other) groups.push({ key: 'other', label: 'Other', color: '#89959d', count: other });
  return groups.map(group => ({ ...group, percent: records.length ? group.count / records.length * 100 : 0 }));
}

/** Current database records, not a historical audit ledger. Calendar boundaries use Manila time. */
export function buildAdminOverview(users: readonly User[], properties: readonly OverviewProperty[], bookings: readonly OverviewBooking[], now: Date, days = 30) {
  const end = now.getTime();
  const period = [7, 30, 90].includes(days) ? days : 30;
  const start = Date.parse(manilaDay(now) + 'T00:00:00+08:00') - (period - 1) * day;
  const accounts = users.filter(user => user.role === 'tenant' || user.role === 'owner');
  const tenants = accounts.filter(user => user.role === 'tenant');
  const owners = accounts.filter(user => accountRole(user) === 'owner');
  const managers = accounts.filter(user => accountRole(user) === 'manager');
  const validDate = (value?: string) => Number.isFinite(timestamp(value)) && timestamp(value) <= end;
  const inWindow = (value?: string) => validDate(value) && timestamp(value) >= start;
  const recentFirst = <T extends { id: number; created_at?: string }>(records: readonly T[]) => [...records].sort((a, b) => timestamp(b.created_at) - timestamp(a.created_at) || Number(b.id) - Number(a.id));
  const newAccounts = recentFirst(accounts.filter(user => inWindow(user.created_at)));
  const newProperties = recentFirst(properties.filter(property => inWindow(property.created_at)));
  const monthKey = manilaDay(now).slice(0, 7);
  const [year, month] = monthKey.split('-').map(Number);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 6 + index, 1));
    const key = date.toISOString().slice(0, 7);
    const inMonth = (value?: string) => validDate(value) && manilaDay(new Date(value!)).startsWith(key);
    return {
      key, label: date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
      fullLabel: date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      tenants: tenants.filter(user => inMonth(user.created_at)).length,
      owners: owners.filter(user => inMonth(user.created_at)).length,
      managers: managers.filter(user => inMonth(user.created_at)).length,
      properties: properties.filter(property => inMonth(property.created_at)).length,
    };
  });
  const percent = (count: number) => accounts.length ? count / accounts.length * 100 : 0;
  const ownerPercent = percent(owners.length);
  const managerEnd = percent(owners.length + managers.length);
  const registrationMax = Math.max(2, Math.ceil(Math.max(...months.flatMap(point => [point.tenants, point.owners, point.managers, point.properties])) / 2) * 2);
  return {
    colors, period, start, end, tenants: tenants.length, owners: owners.length, managers: managers.length, totalAccounts: accounts.length,
    tenantPercent: percent(tenants.length), ownerPercent, managerPercent: percent(managers.length),
    pieBackground: accounts.length ? `conic-gradient(${colors.owners} 0% ${ownerPercent}%, ${colors.managers} ${ownerPercent}% ${managerEnd}%, ${colors.tenants} ${managerEnd}% 100%)` : '#e7eeeb',
    newTenants: newAccounts.filter(user => user.role === 'tenant').length,
    newOwners: newAccounts.filter(user => accountRole(user) === 'owner').length,
    newManagers: newAccounts.filter(user => accountRole(user) === 'manager').length,
    newProperties: newProperties.length, totalProperties: properties.length,
    pendingVerifications: accounts.filter(user => user.role === 'owner' && user.owner_verification_status === 'pending' && (!user.owner_onboarding_required || user.owner_application_status==='pending')).length,
    pendingProperties: properties.filter(property => property.status === 'pending').length,
    recentUsers: newAccounts.slice(0, 5), recentProperties: newProperties.slice(0, 5), newAccounts: newAccounts.length,
    undatedAccounts: accounts.filter(user => !validDate(user.created_at)).length,
    undatedProperties: properties.filter(property => !validDate(property.created_at)).length,
    months, registrationMax, registrationTotal: months.reduce((sum, point) => sum + point.tenants + point.owners + point.managers + point.properties, 0),
    propertyStatuses: statusCounts(properties, [['approved', 'Active', '#16877e'], ['pending', 'Pending review', '#d2932e'], ['suspended', 'Inactive', '#89959d']]),
    bookingStatuses: statusCounts(bookings, [['pending', 'Pending', '#d2932e'], ['confirmed', 'Confirmed', '#16877e'], ['checked_in', 'Checked in', '#527ec4'], ['completed', 'Completed', '#7964c4'], ['rejected', 'Rejected', '#c45b6c'], ['cancelled', 'Cancelled', '#89959d']]),
    totalBookings: bookings.length,
  };
}
