import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal, SimpleChange } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner lease records and actions', () => {
  let dashboard: DashboardComponent;
  let http: HttpTestingController;
  const lease = { id: 1, booking_id: 11, tenant_id: 2, room_id: 3, tenant_name: 'Maria Santos', tenant_email: 'maria@example.com', tenant_phone: '09171234567', room_number: '101', boarding_house_name: 'Cozy House', start_date: '2026-10-01', end_date: null, monthly_rate: 1500, status: 'active', booking_reference: 'BK-11', booking_status: 'confirmed', notes: 'Please provide a desk.', number_of_occupants: 2, capacity: 3, property_rules: 'No smoking.' };
  const payment = { id: 1, booking_id: '11', amount: 1500, payment_status: 'paid', payment_for: 'rent', created_at: '2026-10-01', room_number: '101', boarding_house_name: 'Cozy House' };
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-10T03:00:00Z'));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: {} },
      { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } }],
    });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    dashboard.user = { id: 7, role: 'owner', full_name: 'Owner', email: 'owner@example.com' }; dashboard.token = 'owner-token';
    http = TestBed.inject(HttpTestingController); dashboard.leases.set([lease]); dashboard.payments.set([payment, { ...payment, id: 2, booking_id: '22' }, { ...payment, id: 3, amount: 500, payment_status: 'pending' }]);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers(); });
  const flushRefresh = () => { for (const request of http.match(req => req.method === 'GET')) request.flush(request.request.url.endsWith('/leases') ? dashboard.leases() : []); };

  it('opens all lease details without changing any records', () => {
    dashboard.viewLease(lease); expect(dashboard.selectedLease()).toEqual(lease); expect(http.match(() => true)).toHaveLength(0);
    dashboard.closeLeaseDetails(); expect(dashboard.selectedLease()).toBeNull();
  });
  it('allows editing active and ended owner leases, with safe cancellation and no write on open', () => {
    expect(dashboard.canEditLease(lease)).toBe(true); expect(dashboard.canEditLease({ ...lease, status: 'ended' })).toBe(true); expect(dashboard.canEditLease({ ...lease, status: 'cancelled' })).toBe(false);
    dashboard.viewLease(lease); dashboard.requestLeaseEdit(); expect(dashboard.editingLease()).toBe(true); dashboard.onNavigationEscape(); expect(dashboard.editingLease()).toBe(false); expect(dashboard.selectedLease()).toEqual(lease);
    dashboard.user = { ...dashboard.user, role: 'tenant' }; expect(dashboard.canEditLease(lease)).toBe(false); expect(http.match(() => true)).toHaveLength(0);
  });
  it('blocks dismissal while saving edits and refreshes the changed lease without touching payments', () => {
    const history = dashboard.payments(); dashboard.viewLease(lease); dashboard.requestLeaseEdit(); dashboard.onLeaseEditBusy(true);
    dashboard.closeLeaseDetails(); dashboard.cancelLeaseEdit(); dashboard.onNavigationEscape(); expect(dashboard.editingLease()).toBe(true); expect(dashboard.selectedLease()).toEqual(lease);
    dashboard.onLeaseEditBusy(false); dashboard.onLeaseEdited({ ...lease, monthly_rate: 1800 });
    expect(dashboard.editingLease()).toBe(false); expect(dashboard.selectedLease()?.monthly_rate).toBe(1800); expect(dashboard.leases()[0].monthly_rate).toBe(1800); expect(dashboard.payments()).toEqual(history); expect(dashboard.dashboardAlerts()).toEqual([]); flushRefresh();
  });
  it('ignores pre-edit polling data and clears the editor on an authenticated session change', () => {
    dashboard.viewLease(lease); dashboard.requestLeaseEdit(); dashboard.load(); const stale = http.match(req => req.method === 'GET');
    dashboard.onLeaseEditBusy(true); dashboard.onLeaseEditBusy(false); dashboard.onLeaseEdited({ ...lease, monthly_rate: 1800 });
    for (const request of stale) request.flush(request.request.url.endsWith('/leases') ? [lease] : []);
    expect(dashboard.leases()[0].monthly_rate).toBe(1800); flushRefresh();
    dashboard.requestLeaseEdit(); dashboard.onLeaseEditBusy(true); dashboard.token = 'new-token'; dashboard.ngOnChanges({ token: new SimpleChange('owner-token', 'new-token', false) });
    expect(dashboard.editingLease()).toBe(false); expect(dashboard.savingLease()).toBe(false); expect(dashboard.selectedLease()).toBeNull(); flushRefresh();
  });
  it('offers deletion only for ended leases owned by an owner role', () => {
    expect(dashboard.canDeleteLease(lease)).toBe(false); expect(dashboard.canDeleteLease({ ...lease, status: 'cancelled' })).toBe(false);
    expect(dashboard.canDeleteLease({ ...lease, status: 'ended' })).toBe(true);
    dashboard.user = { ...dashboard.user, role: 'tenant' }; expect(dashboard.canDeleteLease({ ...lease, status: 'ended' })).toBe(false);
  });
  it('offers reactivation only for ended owner leases and lets Escape cancel safely', () => {
    expect(dashboard.canReactivateLease(lease)).toBe(false); expect(dashboard.canReactivateLease({ ...lease, status: 'cancelled' })).toBe(false);
    dashboard.viewLease({ ...lease, status: 'ended' }); dashboard.requestLeaseReactivate(); expect(dashboard.confirmingLeaseReactivate()).toBe(true);
    dashboard.onNavigationEscape(); expect(dashboard.confirmingLeaseReactivate()).toBe(false); expect(dashboard.selectedLease()?.status).toBe('ended');
    dashboard.user = { ...dashboard.user, role: 'tenant' }; expect(dashboard.canReactivateLease({ ...lease, status: 'ended' })).toBe(false);
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('blocks dismissal while restoring and refreshes the lease and booking without owner alerts or payment changes', () => {
    const ended = { ...lease, status: 'ended', booking_status: 'completed' }, payments = dashboard.payments();
    dashboard.leases.set([ended]); dashboard.viewLease(ended); dashboard.requestLeaseReactivate(); dashboard.onLeaseReactivateBusy(true); dashboard.closeLeaseDetails(); dashboard.cancelLeaseReactivate();
    expect(dashboard.confirmingLeaseReactivate()).toBe(true); expect(dashboard.selectedLease()).not.toBeNull();
    dashboard.onLeaseReactivateBusy(false); dashboard.onLeaseReactivated({ ...lease, end_date: null });
    expect(dashboard.selectedLease()?.status).toBe('active'); expect(dashboard.leases()[0].status).toBe('active'); expect(dashboard.confirmingLeaseReactivate()).toBe(false);
    expect(dashboard.payments()).toEqual(payments); expect(dashboard.dashboardAlerts()).toEqual([]); flushRefresh();
  });
  it('ignores polling data from before a reactivation and closes stale confirmation if another session restores it', () => {
    const ended = { ...lease, status: 'ended' }; dashboard.leases.set([ended]); dashboard.viewLease(ended); dashboard.requestLeaseReactivate(); dashboard.load(); const stale = http.match(req => req.method === 'GET');
    dashboard.onLeaseReactivateBusy(true); dashboard.onLeaseReactivateBusy(false); dashboard.onLeaseReactivated(lease);
    for (const request of stale) request.flush(request.request.url.endsWith('/leases') ? [ended] : []);
    expect(dashboard.leases()[0].status).toBe('active'); flushRefresh();
    dashboard.viewLease(ended); dashboard.requestLeaseReactivate(); dashboard.load();
    for (const request of http.match(req => req.method === 'GET')) request.flush(request.request.url.endsWith('/leases') ? [lease] : []);
    expect(dashboard.confirmingLeaseReactivate()).toBe(false);
  });
  it('requires deletion confirmation and lets Escape cancel without closing details', () => {
    const ended = { ...lease, status: 'ended', booking_status: 'completed' }; dashboard.viewLease(ended);
    dashboard.confirmLeaseDelete(); expect(http.match(() => true)).toHaveLength(0);
    dashboard.requestLeaseDelete(); expect(dashboard.confirmingLeaseDelete()).toBe(true);
    dashboard.onNavigationEscape(); expect(dashboard.confirmingLeaseDelete()).toBe(false); expect(dashboard.selectedLease()).toEqual(ended);
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('deletes once, retains booking and payment history, and creates no owner notification', () => {
    const ended = { ...lease, status: 'ended', booking_status: 'completed' }; dashboard.leases.set([ended]);
    const paymentHistory = dashboard.payments(); dashboard.viewLease(ended); dashboard.requestLeaseDelete(); dashboard.confirmLeaseDelete(); dashboard.confirmLeaseDelete(); dashboard.closeLeaseDetails();
    expect(dashboard.deletingLease()).toBe(true); expect(dashboard.selectedLease()).not.toBeNull();
    const request = http.expectOne(req => req.method === 'DELETE'); expect(request.request.url).toContain('/leases/1');
    expect(request.request.body).toEqual({ confirmDeletion: true }); expect(request.request.headers.get('Authorization')).toBe('Bearer owner-token');
    request.flush({ deletedId: 1 }); expect(dashboard.leases()).toEqual([]); expect(dashboard.selectedLease()).toBeNull();
    expect(dashboard.payments()).toEqual(paymentHistory); expect(dashboard.deletingLease()).toBe(false); expect(dashboard.dashboardAlerts()).toEqual([]); flushRefresh();
  });
  it('keeps deletion errors in the confirmation card for correction and retry', () => {
    dashboard.viewLease({ ...lease, status: 'ended' }); dashboard.requestLeaseDelete(); dashboard.confirmLeaseDelete();
    http.expectOne(req => req.method === 'DELETE').flush({ message: 'Could not save deletion.' }, { status: 500, statusText: 'Error' });
    expect(dashboard.confirmingLeaseDelete()).toBe(true); expect(dashboard.deletingLease()).toBe(false); expect(dashboard.leaseActionError()).toContain('Could not save');
    dashboard.confirmLeaseDelete(); http.expectOne(req => req.method === 'DELETE').flush({ deletedId: 1 }); flushRefresh();
  });
  it('does not resurrect a deleted lease from stale polling data', () => {
    const ended = { ...lease, status: 'ended' }; dashboard.leases.set([ended]); dashboard.load(); const stale = http.match(req => req.method === 'GET');
    dashboard.viewLease(ended); dashboard.requestLeaseDelete(); dashboard.confirmLeaseDelete(); http.expectOne(req => req.method === 'DELETE').flush({ deletedId: 1 });
    for (const request of stale) request.flush(request.request.url.endsWith('/leases') ? [ended] : []);
    expect(dashboard.leases()).toEqual([]); flushRefresh();
  });
  it('refreshes a lease that changed to active and removes the stale delete confirmation', () => {
    dashboard.viewLease({ ...lease, status: 'ended' }); dashboard.requestLeaseDelete(); dashboard.confirmLeaseDelete();
    http.expectOne(req => req.method === 'DELETE').flush({ message: 'Only ended leases can be deleted.' }, { status: 409, statusText: 'Conflict' });
    for (const request of http.match(req => req.method === 'GET')) request.flush(request.request.url.endsWith('/leases') ? [lease] : []);
    expect(dashboard.confirmingLeaseDelete()).toBe(false); expect(dashboard.selectedLease()?.status).toBe('active'); expect(dashboard.leaseActionError()).toContain('Only ended');
  });
  it('ignores a late delete response after an authenticated session change', () => {
    dashboard.viewLease({ ...lease, status: 'ended' }); dashboard.requestLeaseDelete(); dashboard.confirmLeaseDelete(); const request = http.expectOne(req => req.method === 'DELETE');
    dashboard.token = 'new-token'; dashboard.ngOnChanges({ token: new SimpleChange('owner-token', 'new-token', false) }); request.flush({ deletedId: 1 });
    expect(dashboard.deletingLease()).toBe(false); expect(dashboard.selectedLease()).toBeNull(); expect(dashboard.leases()).toHaveLength(1); flushRefresh();
  });
  it('searches actual tenant email, phone and booking reference', () => {
    for (const query of ['MARIA@EXAMPLE.COM', '0917123', 'BK-11']) { dashboard.leaseSearchQuery = query; expect(dashboard.filteredOwnerLeases()).toEqual([lease]); }
    dashboard.leaseSearchQuery = 'Other tenant'; expect(dashboard.filteredOwnerLeases()).toEqual([]);
  });
  it('filters lease status, property and start dates and resets them', () => {
    dashboard.leaseStatusFilter = 'ended'; expect(dashboard.filteredOwnerLeases()).toEqual([]);
    dashboard.leaseStatusFilter = 'active'; dashboard.leaseStartDate = '2026-10-02'; expect(dashboard.filteredOwnerLeases()).toEqual([]);
    dashboard.resetFilters('leases'); expect(dashboard.filteredOwnerLeases()).toEqual([lease]);
  });
  it('shows only payments linked to this booking, not other stays in the same room', () => {
    expect(dashboard.leasePayments(lease)).toHaveLength(2); expect(dashboard.leasePaymentTotal(lease, 'paid')).toBe(1500); expect(dashboard.leasePaymentTotal(lease, 'pending')).toBe(500);
    dashboard.viewLease(lease); dashboard.paymentMonth = '2020-01'; dashboard.viewLeasePayments(lease);
    expect(dashboard.selectedLease()).toBeNull(); expect(dashboard.filteredPayments()).toHaveLength(2); expect(dashboard.paymentMonth).toBe('');
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { tab: 'payments' } }));
    dashboard.resetFilters('payments'); expect(dashboard.filteredPayments()).toHaveLength(3);
  });
  it('does not guess payment matches when the booking id is missing', () => { expect(dashboard.leasePayments({ ...lease, booking_id: undefined })).toEqual([]); });
  it('requires explicit confirmation and preserves the lease when cancelled', () => {
    dashboard.viewLease(lease); dashboard.confirmLeaseEnd(); expect(http.match(() => true)).toHaveLength(0);
    dashboard.requestLeaseEnd(); expect(dashboard.confirmingLeaseEnd()).toBe(true); expect(dashboard.leaseEndDateInput).toBe('2026-10-10');
    dashboard.cancelLeaseEnd(); expect(dashboard.confirmingLeaseEnd()).toBe(false); expect(dashboard.selectedLease()?.status).toBe('active'); expect(http.match(() => true)).toHaveLength(0);
  });
  it('disables ending for inactive, future leases and tenants', () => {
    expect(dashboard.canEndLease({ ...lease, status: 'ended' })).toBe(false); expect(dashboard.canEndLease({ ...lease, start_date: '2026-10-11' })).toBe(false);
    dashboard.user = { ...dashboard.user, role: 'tenant' }; dashboard.viewLease(lease); expect(dashboard.selectedLease()).toBeNull(); expect(dashboard.canEndLease(lease)).toBe(false);
  });
  it('rejects invalid, future and pre-start dates locally', () => {
    dashboard.viewLease(lease); dashboard.requestLeaseEnd();
    for (const date of ['', '2026-02-30', '2026-09-30', '2026-10-11']) { dashboard.leaseEndDateInput = date; dashboard.confirmLeaseEnd(); expect(dashboard.leaseActionError()).toContain('between'); }
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('ends a lease once, updates related bookings and refreshes dashboard data without owner notifications', () => {
    dashboard.bookings.set([{ id: 11, booking_reference: 'BK-11', room_number: '101', boarding_house_name: 'Cozy House', move_in_date: '2026-10-01', monthly_rate: 1500, status: 'confirmed' }]);
    dashboard.viewLease(lease); dashboard.requestLeaseEnd(); dashboard.confirmLeaseEnd(); dashboard.confirmLeaseEnd(); dashboard.closeLeaseDetails();
    expect(dashboard.endingLease()).toBe(true); expect(dashboard.selectedLease()).not.toBeNull();
    const request = http.expectOne(req => req.method === 'POST'); expect(request.request.url).toContain('/leases/1/end'); expect(request.request.body).toEqual({ endDate: '2026-10-10' }); expect(request.request.headers.get('Authorization')).toBe('Bearer owner-token');
    request.flush({ ...lease, status: 'ended', end_date: '2026-10-10', booking_status: 'completed' });
    expect(dashboard.selectedLease()?.status).toBe('ended'); expect(dashboard.leases()[0].status).toBe('ended'); expect(dashboard.bookings()[0].status).toBe('completed'); expect(dashboard.endingLease()).toBe(false); expect(dashboard.dashboardAlerts()).toEqual([]); flushRefresh();
  });
  it('keeps errors in the confirmation card and allows a safe retry', () => {
    dashboard.viewLease(lease); dashboard.requestLeaseEnd(); dashboard.confirmLeaseEnd();
    http.expectOne(req => req.method === 'POST').flush({ message: 'Could not save the lease' }, { status: 500, statusText: 'Error' });
    expect(dashboard.endingLease()).toBe(false); expect(dashboard.confirmingLeaseEnd()).toBe(true); expect(dashboard.leaseActionError()).toContain('Could not save'); expect(dashboard.selectedLease()?.status).toBe('active');
    dashboard.confirmLeaseEnd(); http.expectOne(req => req.method === 'POST').flush({ ...lease, status: 'ended' }); flushRefresh();
  });
  it('refreshes a lease changed by another session and prevents repeated ending', () => {
    dashboard.viewLease(lease); dashboard.requestLeaseEnd(); dashboard.confirmLeaseEnd();
    http.expectOne(req => req.method === 'POST').flush({ message: 'This lease is no longer active.' }, { status: 409, statusText: 'Conflict' });
    for (const request of http.match(req => req.method === 'GET')) request.flush(request.request.url.endsWith('/leases') ? [{ ...lease, status: 'ended' }] : []);
    expect(dashboard.selectedLease()?.status).toBe('ended'); expect(dashboard.confirmingLeaseEnd()).toBe(false);
  });
  it('ignores stale polling data after an end operation', () => {
    dashboard.viewLease(lease); dashboard.load(); const oldRefresh = http.match(req => req.method === 'GET');
    dashboard.requestLeaseEnd(); dashboard.confirmLeaseEnd(); http.expectOne(req => req.method === 'POST').flush({ ...lease, status: 'ended' });
    for (const request of oldRefresh) request.flush(request.request.url.endsWith('/leases') ? [lease] : []);
    expect(dashboard.leases()[0].status).toBe('ended'); expect(dashboard.selectedLease()?.status).toBe('ended'); flushRefresh();
  });
  it('refreshes open details and closes them if the lease was removed', () => {
    dashboard.viewLease(lease); dashboard.load();
    for (const request of http.match(req => req.method === 'GET')) request.flush(request.request.url.endsWith('/leases') ? [{ ...lease, notes: 'Updated notes' }] : []);
    expect(dashboard.selectedLease()?.notes).toBe('Updated notes'); dashboard.load();
    for (const request of http.match(req => req.method === 'GET')) request.flush([]);
    expect(dashboard.selectedLease()).toBeNull();
  });
  it('opens a row with Enter/Space without intercepting buttons inside it', () => {
    const event = { key: 'Enter', target: 'row', currentTarget: 'row', preventDefault: vi.fn() } as unknown as KeyboardEvent;
    dashboard.onLeaseKeydown(event, lease); expect(dashboard.selectedLease()).toEqual(lease); expect(event.preventDefault).toHaveBeenCalled(); dashboard.closeLeaseDetails();
    dashboard.onLeaseKeydown({ ...event, target: 'button' } as unknown as KeyboardEvent, lease); expect(dashboard.selectedLease()).toBeNull();
  });
  it('Escape cancels confirmation before closing the details card', () => { dashboard.viewLease(lease); dashboard.requestLeaseEnd(); dashboard.onNavigationEscape(); expect(dashboard.confirmingLeaseEnd()).toBe(false); expect(dashboard.selectedLease()).not.toBeNull(); dashboard.onNavigationEscape(); expect(dashboard.selectedLease()).toBeNull(); });
  it('returns focus to the clicked record button when details close', () => {
    const trigger = document.createElement('button'); document.body.appendChild(trigger);
    dashboard.viewLease(lease, { currentTarget: trigger } as unknown as Event); dashboard.closeLeaseDetails();
    expect(document.activeElement).toBe(trigger); trigger.remove();
  });
  it('ignores a late lease response after the authenticated session changes', () => {
    dashboard.viewLease(lease); dashboard.requestLeaseEnd(); dashboard.confirmLeaseEnd();
    const oldRequest = http.expectOne(req => req.method === 'POST'); dashboard.token = 'new-token';
    dashboard.ngOnChanges({ token: new SimpleChange('owner-token', 'new-token', false) });
    oldRequest.flush({ ...lease, status: 'ended' });
    expect(dashboard.selectedLease()).toBeNull(); expect(dashboard.endingLease()).toBe(false); expect(dashboard.leases()[0].status).toBe('active'); flushRefresh();
  });
});
