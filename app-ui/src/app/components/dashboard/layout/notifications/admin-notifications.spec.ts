import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../../dashboard.component';
import { DashboardToolbarComponent } from '../../../dashboard-toolbar/dashboard-toolbar.component';
import { MessagingService } from '../../../../services/messaging.service';
import { RecordActivityService } from '../../../../services/record-activity.service';
import { User } from '../../../../models';
type Property = Parameters<DashboardComponent['viewProperty']>[0];

describe('Admin incoming notifications', () => {
  const admin: User = {id: 98767, full_name: 'Admin', email: 'admin@example.com', role: 'admin'};
  const user: User = {id: 101, full_name: 'New Tenant', email: 'tenant@example.com', role: 'tenant'};
  const property = {id: 201, name: 'Cozy House', status: 'pending'} as Property;
  const key = `bhms:admin:${admin.id}:activity-v1`;
  let dashboard: DashboardComponent, http: HttpTestingController;
  const refresh = (users: User[] = [], properties: Property[] = []) => {
    dashboard.load();
    for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/users') ? users : request.request.url.includes('/boarding-houses') ? properties : []);
  };
  beforeEach(() => {
    vi.useFakeTimers(); localStorage.removeItem(key);
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting(),
      {provide: Router, useValue: {navigate: vi.fn()}}, {provide: ActivatedRoute, useValue: {}},
      {provide: MessagingService, useValue: {unreadCount: signal(9), conversations: signal([{id: 1, contact_name: 'Private conversation'}]), inboxError: signal('Private inbox error')}}]});
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    dashboard.user = admin; dashboard.token = 'admin-test'; dashboard.activity.restore(`admin:${admin.id}`);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers();
    localStorage.removeItem(key); localStorage.removeItem(`bhms:admin:${admin.id}:users-seen-ids`);
  });
  it('detects new registrations and pending properties once through normal refreshes', () => {
    refresh([admin], [{...property, id: 200, status: 'approved'}]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
    refresh([admin, user], [property, {...property, id: 202, status: 'approved'}]);
    expect(dashboard.dashboardAlerts().map(alert => alert.target?.type).sort()).toEqual(['property', 'user']);
    expect(dashboard.dashboardAlerts().map(alert => alert.message).join(' ')).toContain('New Tenant');
    expect(dashboard.dashboardAlerts().map(alert => alert.message).join(' ')).toContain('Cozy House');
    refresh([admin, {...user, full_name: 'Edited name'}], [property]);
    dashboard.go('users'); dashboard.go('properties');
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
    expect(dashboard.dashboardAlerts().every(alert => !alert.read)).toBe(true);
    dashboard.showNotice('Property approved.');
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('opens the matching record, clears filters and keeps read history across reloads', () => {
    refresh(); refresh([user], [property]);
    dashboard.userSearchQuery = 'hidden'; dashboard.userRoleFilter = 'owner';
    dashboard.openDashboardAlert(dashboard.dashboardAlerts().find(alert => alert.target?.type === 'user')!);
    expect(TestBed.inject(Router).navigate).toHaveBeenLastCalledWith([], expect.objectContaining({queryParams: {tab: 'users'}}));
    expect(dashboard.selectedAccount()?.id).toBe(user.id);
    expect(dashboard.userSearchQuery).toBe(''); expect(dashboard.userRoleFilter).toBe('all');
    dashboard.adminPropertySearchQuery = 'hidden'; dashboard.adminPropertyStatusFilter = 'approved';
    dashboard.openDashboardAlert(dashboard.dashboardAlerts().find(alert => alert.target?.type === 'property')!);
    expect(TestBed.inject(Router).navigate).toHaveBeenLastCalledWith([], expect.objectContaining({queryParams: {tab: 'properties'}}));
    expect(dashboard.selectedProperty()?.id).toBe(property.id);
    expect(dashboard.selectedAccount()).toBeNull(); expect(dashboard.adminPropertyStatusFilter).toBe('all');
    const restored = new RecordActivityService(); restored.restore(`admin:${admin.id}`);
    expect(restored.alerts()).toHaveLength(2); expect(restored.alerts().every(alert => alert.read)).toBe(true);
    restored.observe('user', [user, {...user, id: 102}]); expect(restored.alerts()).toHaveLength(3);
    restored.restore('admin:98768'); expect(restored.alerts()).toEqual([]);
  });
  it('safely navigates without opening another record if an alert target was removed', () => {
    refresh(); refresh([user], [property]); const alert = dashboard.dashboardAlerts()[0];
    refresh(); dashboard.openDashboardAlert(alert);
    expect(dashboard.selectedProperty()).toBeNull(); expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('announces a property newly submitted for review, but not approval or account edits', () => {
    refresh([user], [{...property, status: 'approved'}]);
    refresh([{...user, full_name: 'Changed name'}], [property]);
    expect(dashboard.dashboardAlerts()).toHaveLength(1);
    expect(dashboard.dashboardAlerts()[0].target?.type).toBe('property');
    refresh([user], [{...property, status: 'approved'}]); expect(dashboard.dashboardAlerts()).toHaveLength(1);
  });
  it('restores only incoming admin alerts from older stored histories', () => {
    const stored = [
      {id: 1, message: 'Property saved.', tab: 'properties'},
      {id: 2, message: 'New user registered.', target: {type: 'user', recordId: user.id}, read: true},
      {id: 3, message: 'New pending property.', target: {type: 'property', recordId: property.id}},
      {id: 4, message: 'New booking.', target: {type: 'booking', recordId: 5}},
    ].map(alert => ({...alert, createdAt: '2026-10-26T12:00:00Z'}));
    localStorage.setItem(key, JSON.stringify({alerts: stored, known: {user: {'101': ''}, property: {'201': 'pending'}}}));
    const restored = new RecordActivityService(); restored.restore(`admin:${admin.id}`);
    expect(restored.alerts().map(alert => alert.id)).toEqual([2, 3]); expect(restored.alerts()[0].read).toBe(true);
    restored.observe('user', [user]); restored.observe('property', [property]); expect(restored.alerts()).toHaveLength(2);
  });
  it('renders admin messages and bell controls, showing only Coming soon for messages', () => {
    const fixture = TestBed.createComponent(DashboardToolbarComponent);
    fixture.componentRef.setInput('user', admin); fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('.toolbar-circle')).toHaveLength(3);
    expect(root.querySelector('[aria-label="Open apps and shortcuts"]')).toBeNull();
    const message = root.querySelector<HTMLButtonElement>('[aria-label="Open messages"]')!;
    expect(message.querySelector('.toolbar-message-count')).toBeNull(); message.click(); fixture.detectChanges();
    expect(root.querySelector('.toolbar-coming-soon')?.textContent).toContain('Coming soon');
    expect(root.querySelector('.toolbar-panel')?.textContent).not.toContain('Private');
    expect(root.querySelector('.toolbar-chat-preview,.toolbar-account-action')).toBeNull();
    root.querySelector<HTMLButtonElement>('[aria-label^="Open notifications"]')!.click(); fixture.detectChanges();
    expect(root.querySelector('.toolbar-coming-soon')).toBeNull();
    expect(root.querySelector('.toolbar-panel')?.textContent).toContain('No notifications yet.');
    fixture.destroy();
  });
});
