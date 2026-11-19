import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, SimpleChange, signal } from '@angular/core';
import { DeferBlockState, TestBed } from '@angular/core/testing';
import { ActivatedRoute, NavigationEnd, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { filter, firstValueFrom, take } from 'rxjs';
import { DashboardComponent } from '../../dashboard.component';
import { DashboardToolbarComponent } from '../../../dashboard-toolbar/dashboard-toolbar.component';
import { MessagingService } from '../../../../services/messaging.service';

describe('Dashboard request notifications', () => {
  let dashboard: DashboardComponent;
  let http: HttpTestingController;
  const navigate = vi.fn();
  it('routes a utility bill alert to the tenant payment workspace and acknowledges it',()=>{
    dashboard.user={...owner,role:'tenant'};dashboard.activity.restore('tenant:99192');
    dashboard.activity.add('New electricity and water bill',{type:'utility_bill',recordId:39},'payments');
    expect(dashboard.sidebarCount('payments')).toBe(1);
    const alert=dashboard.dashboardAlerts()[0];dashboard.openDashboardAlert(alert);
    expect(dashboard.highlightedUtilityCharge()).toBe(39);expect(alert.target?.type).toBe('utility_bill');
    expect(dashboard.dashboardAlerts()[0].read).toBe(true);expect(navigate).toHaveBeenCalled();
    localStorage.removeItem('bhms:tenant:99192:activity-v1');
  });

  const owner = { id: 1, role: 'owner' as const, full_name: 'Owner', email: 'owner@example.com' };
  const booking = (id: number | string) => ({ id, status: 'pending', tenant_name: 'Alice Brown', room_number: '101', boarding_house_name: 'Cozy House' });
  const visit = (id: number | string) => ({ ...booking(id), created_at: '2026-10-02T08:00:00Z' });
  const payment = (id: number | string, role: string | null = 'tenant') => ({ id, amount: '1500', payment_for: 'rent', payment_method: 'gcash', payment_status: 'paid', submitted_by_role: role, tenant_name: 'Alice Brown', room_number: '101', boarding_house_name: 'Cozy House', created_at: '2026-10-02T08:00:00Z' });

  function refresh(bookings: unknown[] = [], visits: unknown[] = [], payments: unknown[] = []): void {
    dashboard.load();
    for (const request of http.match(() => true)) {
      request.flush(request.request.url.endsWith('/bookings') ? bookings : request.request.url.endsWith('/visits') ? visits : request.request.url.endsWith('/payments') ? payments : []);
    }
  }

  beforeEach(async () => {
    for (const account of ['owner:1', 'owner:2', 'tenant:1']) { localStorage.removeItem(`bhms:${account}:activity-v1`); localStorage.removeItem(`bhms:${account}:sidebar-seen-v1`); }
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 2, 12));
    navigate.mockClear();
    await TestBed.configureTestingModule({imports:[DashboardToolbarComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: {} },
        { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } },
      ],
    });
    await TestBed.compileComponents();
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    dashboard.user = owner; dashboard.activity.restore('owner:1');
    dashboard.token = 'owner-token';
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    dashboard.ngOnDestroy();
    http.verify();
    vi.useRealTimers();
  });


  it('polls maintenance on other pages, counts new pending records, and routes its bell alert', () => {
    dashboard.sidebarBadges.restore('owner:1'); dashboard.page.set('overview');
    refresh(); dashboard.load();
    const requests=http.match(()=>true);
    expect(requests.some(request=>request.request.url.endsWith('/maintenance'))).toBe(true);
    for(const request of requests) request.flush(request.request.url.endsWith('/maintenance') ? [{id:61,status:'pending',title:'Broken light',tenant_name:'Maria',room_number:'101',property_name:'Main'}] : []);
    expect(dashboard.sidebarCount('maintenance')).toBe(1);
    const alert=dashboard.dashboardAlerts().find(alert=>alert.target?.type==='maintenance')!;
    expect(alert.message).toContain('Broken light'); expect(dashboard.activity.isNew('maintenance',61)).toBe(true);
    dashboard.go('maintenance'); expect(dashboard.sidebarCount('maintenance')).toBe(0);
    expect(dashboard.activity.isNew('maintenance',61)).toBe(true);
    dashboard.openDashboardAlert(alert);
    expect(dashboard.requestedMaintenanceRecord()?.id).toBe(61);
    expect(dashboard.activity.isNew('maintenance',61)).toBe(false);
    dashboard.onMaintenanceRecordOpened(61); expect(dashboard.requestedMaintenanceRecord()).toBeNull();
  });
  it('does not treat the initial records as newly received requests', () => {
    refresh([booking(1)], [visit(1)]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
  });
  it('does not notify the owner about their manually entered lease booking', () => {
    refresh(); refresh([{ ...booking(10), booking_reference: 'LS-1234', status: 'confirmed' }]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
    expect(dashboard.notice()).not.toContain('New booking');
  });
  it('does not notify or highlight an owner-created lease on refresh', () => {
    dashboard['setData']('leases',[]);
    dashboard['setData']('leases',[{id:11,booking_id:22,booking_reference:'LS-OWNER',room_number:'102',boarding_house_name:'Main',start_date:'2026-10-28',monthly_rate:2000,status:'active'}]);
    expect(dashboard.leases()).toHaveLength(1);expect(dashboard.dashboardAlerts()).toEqual([]);expect(dashboard.activity.isNew('lease',11)).toBe(false);
  });
  it('excludes sandbox gateway records from rent totals and incoming owner alerts', () => {
    refresh(); refresh([],[],[{ ...payment(1), payment_provider: 'paymongo', gateway_livemode: false }]);
    expect(dashboard.paymentTotal('paid')).toBe(0); expect(dashboard.dashboardAlerts()).toEqual([]);
    expect(dashboard.paymentStatusLabel(dashboard.payments()[0])).toBe('TEST · Paid');
  });
  it('notifies once when provider confirmation changes a pending checkout to paid', () => {
    const record = { ...payment(1), payment_provider: 'paymongo', gateway_livemode: true, payment_status: 'pending' };
    refresh([],[],[record]); refresh([],[],[{ ...record, payment_status:'paid' }]);
    expect(dashboard.dashboardAlerts()).toHaveLength(1); expect(dashboard.dashboardAlerts()[0].message).toContain('GCash payment verified');
    refresh([],[],[{ ...record, payment_status:'paid' }]); expect(dashboard.dashboardAlerts()).toHaveLength(1);
  });
  it('labels new pending checkout notifications as awaiting payment, not rent received', () => {
    refresh(); refresh([],[],[{ ...payment(1), payment_provider:'paymongo', gateway_livemode:true, payment_status:'pending' }]);
    expect(dashboard.dashboardAlerts()[0].message).toContain('checkout started'); expect(dashboard.notice()).toBe('');
  });

  it('defaults to all move in dates, including past records, and resets to all dates', () => {
    dashboard.bookings.set(['2026-10-01', '2026-10-02', '2026-10-03'].map((move_in_date, i) => ({ ...booking(i + 1), id: i + 1, booking_reference: `BK-${i}`, move_in_date, monthly_rate: 1500 })));
    expect(dashboard.bookingDateFilter).toBe('all');
    expect(dashboard.bookingDateFilterLabel()).toBe('All move in dates');
    expect(dashboard.filteredOwnerBookings().map(record => record.id)).toEqual([1, 2, 3]);
    dashboard.bookingDateFilter = 'custom';
    dashboard.bookingStartDate = '2026-10-03';
    expect(dashboard.filteredOwnerBookings().map(record => record.id)).toEqual([3]);
    dashboard.resetFilters('bookings');
    expect(dashboard.bookingDateFilter).toBe('all');
    expect(dashboard.bookingDateRange()).toEqual({ start: '', end: '' });
    expect(dashboard.filteredOwnerBookings()).toHaveLength(3);
  });

  for (const [preset, start, end] of [
    ['this_week', '2026-09-28', '2026-10-04'],
    ['next_week', '2026-10-05', '2026-10-11'],
    ['this_month', '2026-10-01', '2026-10-31'],
    ['next_month', '2026-11-01', '2026-11-30'],
  ]) {
    it(`filters ${preset} using inclusive calendar boundaries`, () => {
      dashboard.bookingDateFilter = preset;
      expect(dashboard.bookingDateRange()).toEqual({ start, end });
      dashboard.bookings.set(['2026-09-27', start, end, '2026-12-01'].map((move_in_date, i) => ({ ...booking(i + 1), id: i + 1, booking_reference: `BK-${i}`, move_in_date, monthly_rate: 1500 })));
      expect(dashboard.filteredOwnerBookings().map(record => record.id)).toEqual([2, 3]);
    });
  }

  it('handles Sunday, year rollover, leap months, and local midnight', () => {
    dashboard.bookingDateFilter = 'this_week';
    expect(dashboard.bookingDateRange(new Date(2026, 9, 4))).toEqual({ start: '2026-09-28', end: '2026-10-04' });
    dashboard.bookingDateFilter = 'next_week';
    expect(dashboard.bookingDateRange(new Date(2026, 11, 31))).toEqual({ start: '2027-01-04', end: '2027-01-10' });
    dashboard.bookingDateFilter = 'next_month';
    expect(dashboard.bookingDateRange(new Date(2026, 11, 31))).toEqual({ start: '2027-01-01', end: '2027-01-31' });
    expect(dashboard.bookingDateRange(new Date(2028, 0, 31))).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    dashboard.bookingDateFilter = 'all';
    expect(dashboard.bookingDateRange(new Date(2026, 9, 2, 0, 1))).toEqual({ start: '', end: '' });
  });

  it('combines custom dates with search, status, and property, and reports inverted dates', () => {
    dashboard.bookings.set([{ ...booking(1), id: 1, booking_reference: 'BK-1', move_in_date: '2026-10-14', monthly_rate: 1500, tenant_email: 'alice@example.com', tenant_phone: '09171234567' }]);
    dashboard.bookingDateFilter = 'custom';
    dashboard.bookingStartDate = '2026-10-14';
    dashboard.bookingEndDate = '2026-10-14';
    dashboard.bookingStatusFilter = 'pending';
    dashboard.bookingPropertyFilter = 'Cozy House';
    for (const query of ['alice@example.com', '09171234567', 'BK-1']) {
      dashboard.bookingSearchQuery = query;
      expect(dashboard.filteredOwnerBookings()).toHaveLength(1);
    }
    dashboard.bookingEndDate = '2026-10-13';
    expect(dashboard.bookingCustomRangeInvalid()).toBe(true);
    expect(dashboard.filteredOwnerBookings()).toHaveLength(0);
    dashboard.bookingDateFilter = 'this_month';
    expect(dashboard.bookingCustomRangeInvalid()).toBe(false);
    expect(dashboard.filteredOwnerBookings()).toHaveLength(1);
  });

  it('selects completed visits for deletion but approves only selected pending requests', () => {
    const records = [visit(1), { ...visit(2), status: 'approved' }, { ...visit(3), status: 'declined' }];
    refresh([], records);
    dashboard.toggleAllVisitSelections();
    expect([...dashboard.selectedVisitIds()]).toEqual([1, 2, 3]);
    expect(dashboard.selectedPendingVisitIds()).toEqual([1]);
    expect(dashboard.selectedDeletableVisitIds()).toEqual([3]);
    dashboard.approveSelectedVisits();
    http.expectNone(request => request.method === 'PATCH');
    expect(dashboard.requestReview()?.ids).toEqual([1]);
    dashboard.confirmRequestReview();
    const request = http.expectOne((request) => request.method === 'PATCH');
    expect(request.request.body).toEqual({ ids: [1], status: 'approved' });
    request.flush([{ ...visit(1), status: 'approved' }]);
    for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/visits') ? records.map((record) => ({ ...record, status: record.id === 1 ? 'approved' : record.status })) : []);
    expect(dashboard.dashboardAlerts()).toEqual([]);
  });

  it('requires confirmation, deletes selected visits only once, and clears removed details and selection', () => {
    refresh([], [{...visit(1),status:'cancelled'}, { ...visit(2), status: 'declined' }, visit(3)]);
    dashboard.toggleVisitSelection(1);
    dashboard.toggleVisitSelection(2);
    dashboard.requestSelectedVisitsDelete();
    expect(dashboard.visitPendingDeleteIds()).toEqual([1, 2]);
    expect(http.match(() => true)).toHaveLength(0);
    dashboard.cancelVisitDelete();
    expect(dashboard.visitPendingDeleteIds()).toEqual([]);
    dashboard.viewVisitRequest(dashboard.visitRequests()[0]);
    dashboard.requestSelectedVisitsDelete();
    dashboard.confirmVisitDelete();
    dashboard.confirmVisitDelete();
    const requests = http.match((request) => request.method === 'DELETE');
    expect(requests).toHaveLength(1);
    expect(requests[0].request.url).toContain('/visits/bulk');
    expect(requests[0].request.body).toEqual({ ids: [1, 2] });
    requests[0].flush([{ id: '1' }, { id: '2' }]);
    // A stale poll must not put just-deleted records back on screen.
    for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/visits') ? [visit(1), visit(2), visit(3)] : []);
    expect(dashboard.visitRequests().map((visit) => visit.id)).toEqual([3]);
    expect(dashboard.selectedVisitRequest()).toBeNull();
    expect(dashboard.selectedVisitIds().size).toBe(0);
    expect(dashboard.visitPendingDeleteIds()).toEqual([]);
    expect(dashboard.deletingVisits()).toBe(false);
    expect(dashboard.notice()).toBe('2 visit requests deleted.');
    expect(dashboard.dashboardAlerts()).toEqual([]);
  });

  it('keeps the visit confirmation and selection available after a deletion error', () => {
    refresh([], [{...visit(1),status:'declined'}]);
    dashboard.toggleVisitSelection(1);
    dashboard.requestSelectedVisitsDelete();
    dashboard.confirmVisitDelete();
    http.expectOne((request) => request.method === 'DELETE').flush({ message: 'Deletion failed.' }, { status: 500, statusText: 'Error' });
    expect(dashboard.visitPendingDeleteIds()).toEqual([1]);
    expect(dashboard.selectedVisitIds().has(1)).toBe(true);
    expect(dashboard.visitRequests()).toHaveLength(1);
    expect(dashboard.visitDeleteError()).toBe('Deletion failed.');
    expect(dashboard.deletingVisits()).toBe(false);
    expect(dashboard.dashboardAlerts()).toEqual([]);
  });

  it('does not send a visit deletion without selected records or for a tenant session', () => {
    dashboard.requestSelectedVisitsDelete();
    dashboard.confirmVisitDelete();
    expect(http.match(() => true)).toHaveLength(0);
    refresh([], [visit(1)]);
    dashboard.toggleVisitSelection(1);
    dashboard.user = { ...owner, role: 'tenant' }; dashboard.activity.restore('tenant:1');
    dashboard.requestSelectedVisitsDelete();
    dashboard.confirmVisitDelete();
    expect(dashboard.visitPendingDeleteIds()).toEqual([]);
    expect(http.match(() => true)).toHaveLength(0);
  });

  it('protects pending and recent approved visits, and filters mixed selections to eligible records', () => {
    refresh([], [visit(1), {...visit(2),status:'approved',preferred_visit_date:'2099-01-01',preferred_visit_time:'10:00'}, {...visit(3),status:'approved',preferred_visit_date:'2020-01-01',preferred_visit_time:'10:00'}, {...visit(4),status:'declined'}]);
    dashboard.requestSelectedVisitsDelete(dashboard.visitRequests()[0]);
    expect(dashboard.visitPendingDeleteIds()).toEqual([]);
    dashboard.toggleAllVisitSelections();
    expect(dashboard.selectedPendingVisitIds()).toEqual([1]);
    expect(dashboard.selectedDeletableVisitIds()).toEqual([3,4]);
    dashboard.requestSelectedVisitsDelete();
    expect(dashboard.visitPendingDeleteIds()).toEqual([3,4]);
    expect(http.match(request=>request.method==='DELETE')).toHaveLength(0);
  });

  it('copies the full booking reference and reports clipboard failures without changing records', async () => {
    const record = { ...booking(1), id: 1, booking_reference: 'BK-1790702371234567', move_in_date: '2026-10-14', monthly_rate: 1500 };
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      await dashboard.copyBookingReference(record);
      expect(writeText).toHaveBeenCalledWith(record.booking_reference);
      expect(dashboard.notice()).toBe('Booking reference copied.');
      writeText.mockRejectedValueOnce(new Error('Permission denied'));
      await dashboard.copyBookingReference(record);
      expect(dashboard.notice()).toContain('Could not copy the reference.');
      expect(dashboard.dashboardAlerts()).toEqual([]);
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('adds one actionable alert for each new booking and visit with the tenant and room', () => {
    refresh();
    refresh([booking(2)], [visit(3)]);
    const alerts = dashboard.dashboardAlerts();
    expect(alerts).toHaveLength(2);
    expect(dashboard.notice()).toBe('');
    expect(alerts.map((alert) => alert.target)).toEqual([{ type: 'visit', recordId: 3 }, { type: 'booking', recordId: 2 }]);
    expect(alerts.every((alert) => alert.message.includes('Alice Brown') && alert.message.includes('101') && alert.message.includes('Cozy House'))).toBe(true);
    dashboard.openDashboardAlert(alerts[0]);
    expect(dashboard.selectedVisitRequest()?.id).toBe(3);
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { tab: 'visits' } }));
    dashboard.openDashboardAlert(alerts[1]);
    expect(dashboard.selectedVisitRequest()).toBeNull();
    expect(dashboard.selectedBooking()?.id).toBe(2);
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { tab: 'bookings' } }));
  });

  it.each(['overview', 'bookings', 'visits', 'payments'])('keeps incoming updates in the bell without an automatic banner on %s', (page) => {
    dashboard.page.set(page); refresh();
    refresh([booking(2)], [visit(3)], [payment(4)]);
    expect(dashboard.dashboardAlerts()).toHaveLength(3);
    expect(dashboard.dashboardAlerts().map(alert => alert.target?.type).sort()).toEqual(['booking', 'payment', 'visit']);
    expect(dashboard.notice()).toBe('');
    refresh([booking(2)], [visit(3)], [payment(4)]);
    expect(dashboard.dashboardAlerts()).toHaveLength(3); expect(dashboard.notice()).toBe('');
  });

  it('does not replace a local action confirmation when incoming updates arrive', () => {
    refresh(); dashboard.showNotice('Room added.', false, 'rooms');
    refresh([booking(2)], [visit(3)], [payment(4)]);
    expect(dashboard.notice()).toBe('Room added.'); expect(dashboard.dashboardAlerts()).toHaveLength(3);
  });

  it('keeps automatic tenant booking updates in the bell without a banner', () => {
    dashboard.user = {...owner, role: 'tenant'}; dashboard.activity.restore('tenant:1'); refresh([booking(1)]);
    refresh([{...booking(1), status: 'confirmed'}]);
    expect(dashboard.notice()).toBe(''); expect(dashboard.dashboardAlerts()[0].tab).toBe('bookings');
    expect(dashboard.dashboardAlerts()[0].message).toContain('Owner update');
  });

  it('does not duplicate alerts on repeated refreshes or different database ID types', () => {
    refresh();
    refresh([booking('2')], [visit('3')]);
    refresh([booking(2)], [visit(3)]);
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
    vi.advanceTimersByTime(5000);
    expect(dashboard.notice()).toBe('');
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });

  it('does not re-notify when a previously seen record returns in a later response', () => {
    refresh([booking(1)], [visit(1)]);
    refresh();
    refresh([booking(1)], [visit(1)]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
  });

  it('keeps new-record markers and unread history when visiting a tab, then reads only the opened record', () => {
    refresh(); refresh([booking(2)], [visit(3)]);
    dashboard.go('bookings');
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
    expect(dashboard.activity.isNew('booking', 2)).toBe(true);
    dashboard.viewBooking(dashboard.bookings()[0]);
    expect(dashboard.activity.isNew('booking', 2)).toBe(false);
    expect(dashboard.activity.isNew('visit', 3)).toBe(true);
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });

  it('retains history on token refresh for the same signed-in account', () => {
    dashboard.ngOnChanges({ token: new SimpleChange('', dashboard.token, true) });
    for (const request of http.match(() => true)) request.flush([]);
    refresh([booking(2)]); dashboard.viewBooking(dashboard.bookings()[0]);
    dashboard.token = 'renewed-token'; dashboard.ngOnChanges({ token: new SimpleChange('owner-token', dashboard.token, false) });
    for (const request of http.match(() => true)) request.flush([]);
    expect(dashboard.dashboardAlerts()).toHaveLength(1); expect(dashboard.dashboardAlerts()[0].read).toBe(true);
  });

  it('isolates the feed for a different account and ignores old session responses', () => {
    refresh();
    refresh([booking(2)], [visit(3)]);
    dashboard.load();
    const oldRequests = http.match(() => true);
    dashboard.token = 'another-owner-token';
    dashboard.user = { ...owner, id: 2 };
    dashboard.ngOnChanges({ token: new SimpleChange('owner-token', dashboard.token, false) });
    for (const request of oldRequests) request.flush([booking(999)]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
    for (const request of http.match(() => true)) request.flush([]);
    refresh([booking(4)], [visit(5)]);
    expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });

  it('does not send owner request alerts to tenants', () => {
    dashboard.user = { ...owner, role: 'tenant' }; dashboard.activity.restore('tenant:1');
    refresh();
    refresh([booking(2)]);
    expect(dashboard.dashboardAlerts().some((alert) => alert.target)).toBe(false);
  });

  it('links booking status updates to bookings regardless of the currently open tab', () => {
    dashboard.user = { ...owner, role: 'tenant' }; dashboard.activity.restore('tenant:1');
    dashboard.page.set('properties');
    refresh([booking(1)]);
    refresh([{ ...booking(1), status: 'confirmed' }]);
    const alert = dashboard.dashboardAlerts()[0];
    expect(alert.tab).toBe('bookings');
    dashboard.openDashboardAlert(alert);
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { tab: 'bookings' } }));
  });

  it('keeps tenant self-action confirmations transient and out of the notification bell', () => {
    dashboard.user = { ...owner, role: 'tenant' }; dashboard.activity.restore('tenant:1');
    dashboard.page.set('payments');
    dashboard.showNotice('Payment updated.');
    dashboard.page.set('rooms');
    expect(dashboard.notice()).toBe('Payment updated.');expect(dashboard.dashboardAlerts()).toEqual([]);
  });

  it('keeps owner action confirmations and errors out of the bell while showing transient messages', () => {
    for (const [message, tab] of [['Booking deleted.', 'bookings'], ['Visit request approved.', 'visits'], ['Room added.', 'rooms'], ['Property saved.', 'properties'], ['Could not delete booking.', 'bookings'], ['Payment updated.', 'payments']]) {
      dashboard.showNotice(message, true, tab);
      expect(dashboard.notice()).toBe(message);
      expect(dashboard.dashboardAlerts()).toEqual([]);
    }
    vi.advanceTimersByTime(9999);
    expect(dashboard.notice()).toBe('Payment updated.');
    vi.advanceTimersByTime(1);
    expect(dashboard.notice()).toBe('');
  });

  it('does not turn owner booking status changes or record deletion into incoming alerts', () => {
    refresh([booking(1)], [visit(1)], [payment(1)]);
    refresh([{ ...booking(1), status: 'confirmed' }], [{ ...visit(1), status: 'approved' }], [{ ...payment(1), payment_status: 'refunded' }]);
    refresh();
    refresh([booking(1)], [visit(1)], [payment(1)]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
  });

  it('notifies once for new tenant payments, not initial, owner, admin, or unattributed payments', () => {
    refresh([], [], [payment(1)]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
    const records = [payment(1), payment('2'), payment(3, 'owner'), payment(4, 'admin'), payment(5, null)];
    refresh([], [], records);
    const alerts = dashboard.dashboardAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0].target).toEqual({ type: 'payment', recordId: 2 });
    expect(alerts[0].message).toContain('Alice Brown');
    expect(alerts[0].message).toContain('1,500');
    expect(alerts[0].message).toContain('Cozy House');
    dashboard.paymentMonth = '2030-01';
    dashboard.paymentMethodFilter = 'cash';
    dashboard.paymentRoomFilter = '999';
    dashboard.paymentPropertyFilter = 'Another House';
    dashboard.openDashboardAlert(alerts[0]);
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { tab: 'payments' } }));
    expect(dashboard.filteredPayments()).toHaveLength(5);
    refresh([], [], records.map((record) => ({ ...record, id: Number(record.id) })));
    refresh();
    refresh([], [], records);
    expect(dashboard.dashboardAlerts()).toHaveLength(1);
  });

  it('preserves incoming tenant alerts when a confirmed booking cannot be deleted', () => {
    refresh();
    refresh([{...booking(1),status:'confirmed'}], [visit(1)], [payment(1)]);
    const alerts = dashboard.dashboardAlerts();
    const record = dashboard.bookings()[0];
    dashboard.requestBookingRemoval(record);
    expect(dashboard.bookingRemoval()).toBeNull();
    expect(http.match(() => true)).toHaveLength(0);
    expect(dashboard.dashboardAlerts()).toEqual(alerts);
  });

  it('initializes another account without sending owner payment alerts to tenants', () => {
    refresh([], [], [payment(1)]);
    dashboard.token = '';
    dashboard.ngOnChanges({ token: new SimpleChange('owner-token', '', false) });
    for (const request of http.match(() => true)) request.flush([]);
    dashboard.token = 'another-owner-token';
    dashboard.user = { ...owner, id: 2 };
    dashboard.ngOnChanges({ token: new SimpleChange('', dashboard.token, false) });
    for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/payments') ? [payment(2)] : []);
    refresh([], [], [payment(2)]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
    dashboard.user = { ...owner, role: 'tenant' }; dashboard.activity.restore('tenant:1');
    refresh([], [], [payment(2), payment(3)]);
    expect(dashboard.dashboardAlerts()).toEqual([]);
  });

  it('clears filters so a new request is visible in its destination tab', () => {
    refresh();
    refresh([booking(2)], [visit(3)]);
    dashboard.bookingSearchQuery = 'another tenant';
    dashboard.bookingStatusFilter = 'rejected';
    dashboard.bookingPropertyFilter = 'Another House';
    dashboard.bookingStartDate = '2030-01-01';
    dashboard.bookingDateFilter = 'custom';
    dashboard.openDashboardAlert(dashboard.dashboardAlerts()[1]);
    expect(dashboard.bookingDateFilter).toBe('all');
    expect(dashboard.filteredOwnerBookings().map((record) => record.id)).toEqual([2]);
    dashboard.visitStatusFilter = 'declined';
    dashboard.visitSearchQuery = 'another tenant';
    dashboard.openDashboardAlert(dashboard.dashboardAlerts()[0]);
    expect(dashboard.visitStatusFilter).toBe('all');
    expect(dashboard.visitSearchQuery).toBe('');
  });

  it('still opens the destination tab when the notified record has been deleted', () => {
    refresh();
    refresh([booking(2)]);
    const alert = dashboard.dashboardAlerts()[0];
    refresh();
    dashboard.openDashboardAlert(alert);
    expect(dashboard.selectedBooking()).toBeNull();
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { tab: 'bookings' } }));
  });

  it('allows tenants to open their booking alerts but not owner-only tabs', () => {
    dashboard.user = { ...owner, role: 'tenant' }; dashboard.activity.restore('tenant:1');
    dashboard.activity.add('Owner approved your booking.',{type:'booking',recordId:1},'bookings');
    dashboard.openDashboardAlert(dashboard.dashboardAlerts()[0]);
    expect(navigate).toHaveBeenCalledOnce();
    dashboard.openDashboardAlert({ id: 2, message: 'Room updated.', createdAt: '', tab: 'rooms' });
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('makes a tab-only notification clickable and closes the dropdown', () => {
    const fixture = TestBed.createComponent(DashboardToolbarComponent);
    fixture.componentRef.setInput('user', owner);
    const alert = { id: 1, message: 'Booking status updated.', createdAt: '2026-10-02T08:00:00Z', tab: 'bookings' };
    fixture.componentRef.setInput('alerts', [alert]);
    fixture.componentInstance.toggle('notifications');
    fixture.detectChanges();
    const clicked = vi.fn();
    fixture.componentInstance.alertRequested.subscribe(clicked);
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.toolbar-alert-record')!.click();
    expect(clicked).toHaveBeenCalledWith(alert);
    expect(fixture.componentInstance.openPanel()).toBeNull();
  });

  it('supports All/Unread filtering and mark-all-read without removing history', () => {
    const fixture = TestBed.createComponent(DashboardToolbarComponent);
    fixture.componentRef.setInput('user', owner);
    fixture.componentRef.setInput('alerts', [1, 2].map(id => ({ id, message: `New request ${id}`, createdAt: '2026-10-02T08:00:00Z', read: id === 1 })));
    const toolbar = fixture.componentInstance, read = vi.fn(); toolbar.alertsRead.subscribe(read);
    toolbar.toggle('notifications'); fixture.detectChanges();
    expect(toolbar.alertGroups().map(group => group.label)).toEqual(['Unread', 'Earlier']);
    toolbar.alertFilter.set('unread'); fixture.detectChanges(); expect(fixture.nativeElement.querySelectorAll('.toolbar-alert-record')).toHaveLength(1);
    toolbar.markAllRead(); fixture.detectChanges(); expect(read).toHaveBeenCalledWith([2]);
    expect(toolbar.unreadCount()).toBe(0); expect(toolbar.alerts).toHaveLength(2);
    toolbar.alertFilter.set('all'); fixture.detectChanges(); expect(fixture.nativeElement.querySelectorAll('.toolbar-alert-record')).toHaveLength(2);
    expect(toolbar.alertGroups()[0].label).toBe('Earlier');
  });

  it('keeps the bell unread count when opened and clears only the clicked notification', () => {
    const fixture = TestBed.createComponent(DashboardToolbarComponent);
    fixture.componentRef.setInput('user', owner);
    const alert = { id: 1, message: 'New booking from Alice Brown', createdAt: '2026-10-02T08:00:00Z', target: { type: 'booking' as const, recordId: 2 } };
    fixture.componentRef.setInput('alerts', [alert]);
    fixture.detectChanges();
    const bell = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[aria-label="Open notifications, 1 unread"]')!;
    expect(bell.textContent?.trim()).toBe('1');
    bell.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.unreadCount()).toBe(1);
    const openAlert = vi.fn();
    fixture.componentInstance.alertRequested.subscribe(openAlert);
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.toolbar-alert-record')!.click();
    expect(openAlert).toHaveBeenCalledWith(alert);
    expect(fixture.componentInstance.unreadCount()).toBe(0);
    expect(fixture.componentInstance.alerts).toHaveLength(1);
    expect(fixture.componentInstance.openPanel()).toBeNull();
    fixture.componentRef.setInput('alerts', [{ ...alert, id: 2 }, alert]);
    fixture.detectChanges();
    expect(fixture.componentInstance.unreadCount()).toBe(1);
  });
});

@Component({
  imports: [DashboardComponent],
  template: `<app-dashboard [user]="user" />`,
})
class NotificationTestPage {
  readonly user = { id: 1, role: 'owner' as const, full_name: 'Owner', email: 'owner@example.com' };
}

@Component({ imports: [DashboardComponent], template: `<app-dashboard [user]="user" [token]="'tenant-token'" />` })
class TenantVisitsTestPage {
  readonly user = { id: 2, role: 'tenant' as const, full_name: 'Alice Brown', email: 'alice@example.com' };
}

describe('Tenant visit request dashboard', () => {
  it('routes to My visit requests, fetches requests, and shows read-only details and owner responses', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'dashboard', component: TenantVisitsTestPage }]), provideHttpClient(), provideHttpClientTesting(),
      { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } }], });
    const harness = await RouterTestingHarness.create('/dashboard?tab=visits');
    const dashboard = harness.routeDebugElement!.query(By.directive(DashboardComponent)).componentInstance as DashboardComponent;
    const http = TestBed.inject(HttpTestingController);
    const record = { id: 10, tenant_id: 2, tenant_name: 'Alice Brown', tenant_email: 'alice@example.com', room_number: '101', room_type: 'double', boarding_house_id: 5, boarding_house_name: 'Cozy House', owner_name: 'Alex Owner', owner_email: 'alex@example.com', status: 'pending', created_at: '2026-10-02T08:00:00Z', preferred_visit_date: '2026-10-05', preferred_visit_time: '14:00', message: 'Can I see the room after work?' };
    const requests = http.match(() => true);
    expect(requests.some((request) => request.request.url.endsWith('/visits'))).toBe(true);
    for (const request of requests) request.flush(request.request.url.endsWith('/visits') ? [record] : []);
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    expect(dashboard.page()).toBe('visits');
    expect(root.querySelector('.dashboard-page-header h1')!.textContent).toContain('My visit requests');
    expect([...root.querySelectorAll('.sidebar .nav-item')].some((item) => item.textContent?.includes('My visit requests'))).toBe(true);
    expect(dashboard.visitFilterProperties()).toEqual([{ id: 5, name: 'Cozy House' }]);
    expect(root.querySelector('.tenant-visits-table')!.textContent).toContain('Alex Owner');
    expect(root.querySelector('.tenant-visit-mobile-list')!.textContent).toContain('Cozy House');
    expect(root.querySelector('.visit-bulk-actions')).toBeNull();
    expect(root.querySelector('.tenant-visits-card .card-heading')).toBeNull();
    expect(root.querySelector('.tenant-visits-card .visit-record-controls')).not.toBeNull();
    for (const block of await harness.fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    harness.detectChanges();
    root.querySelector<HTMLButtonElement>('.tenant-visits-table table .visit-tenant-link')!.click();
    harness.detectChanges();
    for (const block of await harness.fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    harness.detectChanges();
    expect(root.querySelector('.visit-details-modal')!.textContent).toContain(record.message);
    expect(root.querySelector('.visit-details-modal')!.textContent).toContain(record.owner_email);
    expect(root.querySelector('.visit-details-modal')!.textContent).not.toContain('Approve visit');
    expect(root.querySelector('.visit-details-modal')!.textContent).not.toContain('Decline visit');
    dashboard.updateVisitStatus([record.id], 'approved');
    expect(http.match(() => true)).toHaveLength(0);
    dashboard.load();
    for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/visits') ? [{ ...record, status: 'approved' }] : []);
    harness.detectChanges();
    expect(dashboard.selectedVisitRequest()?.status).toBe('approved');
    expect(root.querySelector('.visit-details-modal')!.textContent).toContain('Approved');
    dashboard.closeVisitRequestDetails();
    dashboard.visitStatusFilter = 'pending';
    harness.detectChanges();
    expect(root.querySelector('.tenant-visits-table')!.textContent).toContain('No active visits match these filters. Check Archived or change the filters.');
    dashboard.resetFilters('visits');
    dashboard.visitSearchQuery = 'Alex Owner';
    expect(dashboard.filteredVisitRequests()).toHaveLength(1);
    dashboard.visitRequests.set([]);
    harness.detectChanges();
    expect(root.querySelector('.tenant-visits-table')!.textContent).toContain('You have not sent any visit requests yet.');
    http.verify();
  });
});

describe('Notification navigation through Angular Router', () => {
  beforeEach(() => localStorage.removeItem('bhms:owner:1:activity-v1'));
  it('uses the remaining-height layout only on the four owner record tabs, including empty states', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'dashboard', component: NotificationTestPage }]), provideHttpClient(), provideHttpClientTesting(),
        { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } }],
    });
    const harness = await RouterTestingHarness.create('/dashboard?tab=properties');
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match(() => true)) request.flush([]);
    for (const [tab, records] of [['properties', '.property-card-grid'], ['rooms', '.owner-room-grid'], ['payments', '.owner-payment-columns'], ['leases', '.owner-leases-table']]) {
      await harness.navigateByUrl(`/dashboard?tab=${tab}`);
      harness.detectChanges();
      if (tab === 'leases') for (const block of await harness.fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
      const root = harness.routeNativeElement!;
      expect(root.querySelector('.main-content')!.classList.contains('owner-records-page')).toBe(true);
      expect(root.querySelector(records)).not.toBeNull();
      expect(root.querySelector(records)!.textContent).toMatch(/No (properties|rooms|payment|leases)/);
    }
    await harness.navigateByUrl('/dashboard?tab=overview');
    harness.detectChanges();
    expect(harness.routeNativeElement!.querySelector('.main-content')!.classList.contains('owner-records-page')).toBe(false);
    http.verify();
  });

  it('keeps mobile booking cards clickable, selectable, and deletion behind confirmation', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'dashboard', component: NotificationTestPage }]), provideHttpClient(), provideHttpClientTesting(),
        { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } }],
    });
    const harness = await RouterTestingHarness.create('/dashboard?tab=bookings');
    const dashboard = harness.routeDebugElement!.query(By.directive(DashboardComponent)).componentInstance as DashboardComponent;
    const records = ['pending', 'confirmed'].map((status, i) => ({ id: i + 1, booking_reference: `BK-179070237-${i}`, tenant_name: 'Maria Santos', tenant_email: 'maria.santos@example.com', room_number: '101', boarding_house_name: 'Cozy House', move_in_date: '2026-10-14', monthly_rate: 1500, status }));
    dashboard.bookingDateFilter = 'all';
    dashboard.bookings.set(records);
    harness.detectChanges();
    const root = harness.routeNativeElement!;
    expect(root.querySelectorAll('.owner-bookings-table th')).toHaveLength(7);
    expect(root.querySelector('.main-content')!.classList.contains('owner-bookings-page')).toBe(true);
    expect(root.querySelectorAll('.owner-bookings-table .booking-decision-actions')).toHaveLength(1);
    expect(root.querySelector('.owner-bookings-table .booking-tenant-details')!.textContent).toContain('Maria Santos');
    expect(root.querySelector('.booking-custom-range')).toBeNull();
    const dateFilter = root.querySelector<HTMLSelectElement>('select[aria-describedby="booking-date-help"]')!;
    expect([...dateFilter.options].map(option => option.value)).toEqual(['all', 'this_week', 'next_week', 'this_month', 'next_month', 'custom']);
    expect(dateFilter.options[0].textContent).toBe('All move in dates');
    dateFilter.value = 'custom';
    dateFilter.dispatchEvent(new Event('change', { bubbles: true }));
    harness.detectChanges();
    expect(root.querySelectorAll('.booking-custom-range input[type="date"]')).toHaveLength(2);
    dateFilter.value = 'all';
    dateFilter.dispatchEvent(new Event('change', { bubbles: true }));
    harness.detectChanges();
    expect(root.querySelector('.booking-custom-range')).toBeNull();
    const cards = root.querySelectorAll<HTMLElement>('.booking-mobile-card');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('Maria Santos');
    expect(cards[0].textContent).toContain('maria.santos@example.com');
    expect(cards[0].textContent).toContain('Oct 14, 2026');
    expect(cards[0].textContent).toContain('Cozy House');
    expect(cards[0].querySelector<HTMLInputElement>('input')!.disabled).toBe(false);
    expect(cards[1].querySelector<HTMLInputElement>('input')!.disabled).toBe(true);
    cards[0].querySelector<HTMLInputElement>('input')!.click();
    harness.detectChanges();
    expect(dashboard.selectedBookingIds().has(1)).toBe(true);
    expect(dashboard.selectedBookingIds().has(2)).toBe(false);
    expect(dashboard.areAllVisibleBookingsSelected()).toBe(true);
    expect(dashboard.areSomeVisibleBookingsSelected()).toBe(false);
    expect(dashboard.selectedBooking()).toBeNull();
    expect(cards[0].querySelector('.booking-menu-toggle')).toBeNull();
    expect(cards[0].querySelector('.booking-confirm-action')?.textContent?.trim()).toBe('Approve');
    expect(cards[0].querySelector('.booking-decline-action')?.textContent?.trim()).toBe('Decline');
    expect(dashboard.selectedBooking()).toBeNull();
    expect(cards[0].querySelector('.booking-delete-action')).toBeNull();
    expect(TestBed.inject(HttpTestingController).match(() => true)).toHaveLength(0);
    expect(cards[1].querySelector('.booking-menu-toggle')).toBeNull();
    expect(cards[1].querySelector('.booking-view-action')).toBeNull();
    cards[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    harness.detectChanges();
    expect(dashboard.selectedBooking()).toEqual(records[1]);
    expect(dashboard.bookingMenuId()).toBeNull();
    dashboard.closeBookingDetails();
    dashboard.bookingStatusFilter = 'confirmed';
    harness.detectChanges();
    expect(root.querySelectorAll('.booking-mobile-card')).toHaveLength(1);
    TestBed.inject(HttpTestingController).verify();
  });

  it('opens the mobile menu, restores focus on Escape, and closes after tab navigation', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'dashboard', component: NotificationTestPage }]),
        provideHttpClient(), provideHttpClientTesting(),
        { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } },
      ],
    });
    const harness = await RouterTestingHarness.create('/dashboard?tab=properties');
    const menu = harness.routeNativeElement!.querySelector<HTMLButtonElement>('.mobile-navigation-toggle')!;
    menu.click();
    harness.detectChanges();
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(harness.routeNativeElement!.querySelector('.main-content')!.hasAttribute('inert')).toBe(true);
    expect(harness.routeNativeElement!.querySelector('.sidebar-navigation.is-open')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    harness.detectChanges();
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(harness.routeNativeElement!.querySelector('.main-content')!.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(menu);
    menu.click();
    harness.detectChanges();
    const router = TestBed.inject(Router);
    const navigated = firstValueFrom(router.events.pipe(filter((event) => event instanceof NavigationEnd), take(1)));
    const bookingsTab = [...harness.routeNativeElement!.querySelectorAll<HTMLButtonElement>('.sidebar .nav-item')].find((button) => button.textContent?.includes('Bookings'))!;
    bookingsTab.click();
    await navigated;
    harness.detectChanges();
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(bookingsTab.getAttribute('aria-current')).toBe('page');
    expect(router.url).toBe('/dashboard?tab=bookings');
  });

  it.each(['bookings', 'visits', 'payments'])('opens the %s tab from a notification in another tab', async (tab) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'dashboard', component: NotificationTestPage }]),
        provideHttpClient(), provideHttpClientTesting(),
        { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } },
      ],
    });
    const harness = await RouterTestingHarness.create('/dashboard?tab=properties');
    const dashboard = harness.routeDebugElement!.query(By.directive(DashboardComponent)).componentInstance as DashboardComponent;
    expect(dashboard.page()).toBe('properties');
    dashboard.token = 'owner-token';
    dashboard.load();
    for (const request of TestBed.inject(HttpTestingController).match(() => true)) request.flush([]);
    dashboard.load();
    for (const request of TestBed.inject(HttpTestingController).match(() => true)) {
      request.flush(request.request.url.endsWith('/' + tab) ? [{ id: 1, status: 'pending', tenant_name: 'Alice Brown', room_number: '101', boarding_house_name: 'Cozy House', amount: 1500, submitted_by_role: 'tenant', payment_status: 'paid' }] : []);
    }
    harness.detectChanges();
    const toolbar = harness.routeDebugElement!.query(By.directive(DashboardToolbarComponent)).componentInstance as DashboardToolbarComponent;
    toolbar.toggle('notifications');
    harness.detectChanges();
    const router = TestBed.inject(Router);
    const navigated = firstValueFrom(router.events.pipe(filter((event) => event instanceof NavigationEnd), take(1)));
    harness.routeNativeElement!.querySelector<HTMLButtonElement>('.toolbar-alert-record')!.click();
    await navigated;
    harness.detectChanges();
    expect(router.url).toBe(`/dashboard?tab=${tab}`);
    expect(dashboard.page()).toBe(tab);
    expect(toolbar.openPanel()).toBeNull();
    if (tab === 'payments') {
      TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/payments/utilities').flush([]);
      for (const block of await harness.fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
      harness.detectChanges();
      TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/payments/1').flush({ id: 1, amount: 1500, payment_for: 'rent', payment_status: 'pending', created_at: '2026-10-02', tenant_name: 'Alice Brown' });
      harness.detectChanges();
      expect(harness.routeNativeElement!.querySelector('.payment-flow-modal')).not.toBeNull();
    }
    TestBed.inject(HttpTestingController).verify();
  });
});
