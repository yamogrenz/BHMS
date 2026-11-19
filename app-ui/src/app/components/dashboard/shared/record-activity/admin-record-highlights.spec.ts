import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';
import { RecordActivityService } from '../../../../services/record-activity.service';
import { User } from '../../../../models';

describe('Admin new-record indicators', () => {
  const admin: User = {id: 98769, full_name: 'Admin', email: 'admin@example.com', role: 'admin'};
  const oldUser: User = {id: 5, full_name: 'Existing Tenant', email: 'old@example.com', role: 'tenant'};
  const newUser: User = {...oldUser, id: '6' as unknown as number, full_name: 'New Registered Tenant'};
  const property = {id: 17, name: 'Existing Property', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan', status: 'pending'};
  const newProperty = {...property, id: '18' as unknown as number, name: 'New Pending Property'};
  let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let fixture: ComponentFixture<DashboardComponent>, dashboard: DashboardComponent, root: HTMLElement;
  const render = () => { fixture.changeDetectorRef.markForCheck(); fixture.detectChanges(); };
  beforeEach(async () => {
    localStorage.removeItem(`bhms:admin:${admin.id}:activity-v1`);
    params = new BehaviorSubject(convertToParamMap({tab: 'users'}));
    TestBed.configureTestingModule({imports: [DashboardComponent], providers: [provideHttpClient(), provideHttpClientTesting(),
      {provide: Router, useValue: {navigate: vi.fn()}}, {provide: ActivatedRoute, useValue: {queryParamMap: params}},
      {provide: MessagingService, useValue: {unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('')}}]});
    await TestBed.compileComponents();
    fixture = TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user', admin); fixture.detectChanges();
    dashboard = fixture.componentInstance; root = fixture.nativeElement;
    dashboard.activity.observe('user', [oldUser]); dashboard.activity.observe('property', [property]);
    dashboard.users.set([oldUser, newUser]); dashboard.properties.set([property, newProperty]);
    dashboard.activity.observe('user', [oldUser, newUser]); dashboard.activity.observe('property', [property, newProperty]); render();
  });
  afterEach(() => {
    fixture.destroy(); TestBed.inject(HttpTestingController).verify();
    localStorage.removeItem(`bhms:admin:${admin.id}:activity-v1`); localStorage.removeItem(`bhms:admin:${admin.id}:users-seen-ids`);
  });
  it('highlights only new users in both desktop and mobile views, including string IDs', () => {
    for (const selector of ['.users-desktop-table tbody', '.users-mobile-list']) {
      const records = root.querySelector(selector)!;
      expect(records.querySelectorAll('.record-unread')).toHaveLength(1);
      expect(records.querySelector('.record-unread')?.textContent).toContain(newUser.full_name);
      expect(records.querySelector('.record-new-badge')?.textContent?.trim()).toBe('New');
      expect(records.querySelector('.record-unread')?.getAttribute('data-new-record')).toBe('true');
      expect(records.querySelector('.record-unread')?.getAttribute('aria-description')).toContain('Newly received record');
    }
  });
  it('keeps indicators through selection, filtering and tab visits, and persists them', () => {
    root.querySelector<HTMLInputElement>('.users-desktop-table .record-unread input')!.click(); render();
    expect(dashboard.activity.isNew('user', 6)).toBe(true);
    dashboard.userSearchQuery = 'not found'; render(); dashboard.resetFilters('users'); render();
    params.next(convertToParamMap({tab: 'properties'})); render(); params.next(convertToParamMap({tab: 'users'})); render();
    expect(root.querySelector('.users-desktop-table .record-unread')).not.toBeNull();
    const restored = new RecordActivityService(); restored.restore(`admin:${admin.id}`);
    expect(restored.isNew('user', 6)).toBe(true); expect(restored.isNew('property', 18)).toBe(true);
  });
  it.each(['desktop', 'mobile'])('clears only the opened user indicator from the %s view without deleting history', view => {
    root.querySelector<HTMLElement>(view === 'desktop' ? '.users-desktop-table .record-unread' : '.users-mobile-card.record-unread .users-mobile-identity')!.click(); render();
    expect(dashboard.selectedAccount()?.full_name).toBe(newUser.full_name);
    expect(root.querySelector('.users-desktop-table .record-unread,.users-mobile-list .record-unread')).toBeNull();
    expect(dashboard.activity.isNew('property', 18)).toBe(true); expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('highlights new pending properties and clears the indicator when details are opened', () => {
    params.next(convertToParamMap({tab: 'properties'})); render();
    const record = root.querySelector<HTMLElement>('.admin-property-card.record-unread')!;
    expect(root.querySelectorAll('.admin-property-card.record-unread')).toHaveLength(1);
    expect(record.querySelector('.admin-property-card-summary .record-new-badge')).not.toBeNull();
    record.querySelector<HTMLButtonElement>('.admin-property-more')!.click(); render();
    expect(dashboard.activity.isNew('property', 18)).toBe(true);
    expect(record.querySelector('.admin-property-view')).toBeNull();
    record.click(); render();
    expect(dashboard.selectedProperty()?.name).toBe(newProperty.name);
    expect(root.querySelector('.admin-property-card.record-unread')).toBeNull();
    expect(dashboard.activity.isNew('user', 6)).toBe(true); expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('shows no new badge on a property that is no longer pending', () => {
    dashboard.properties.set([property, {...newProperty, status: 'approved'}]);
    params.next(convertToParamMap({tab: 'properties'})); render();
    expect(root.querySelector('.admin-property-card.record-unread,.admin-property-card .record-new-badge')).toBeNull();
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('clears indicators when notifications are marked read, keeping their history', () => {
    dashboard.activity.read(dashboard.dashboardAlerts().map(alert => alert.id)); render();
    expect(root.querySelector('.record-unread,.record-new-badge')).toBeNull();
    params.next(convertToParamMap({tab: 'properties'})); render();
    expect(root.querySelector('.record-unread,.record-new-badge')).toBeNull(); expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
});
