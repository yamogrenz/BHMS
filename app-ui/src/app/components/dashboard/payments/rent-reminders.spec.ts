import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController,provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SimpleChange,signal } from '@angular/core';
import { ActivatedRoute,Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Tenant monthly rent reminders',() => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const navigate = vi.fn();
  const reminder = { id:'11:2026-10',reminder_key:'11:2026-10-20:150000:week',booking_id:11,lease_id:1,rent_month:'2026-10',due_date:'2026-10-20',days_until_due:6,room_number:'101',boarding_house_name:'Cozy House',amount:1500,remaining_amount:1500,status:'unpaid' as const,can_pay:true,message:'Your room fee is due in 6 days. Review and approve your GCash payment.',payment_id:null as number | null,payment_provider:null as string | null,has_unallocated_payments:false };
  beforeEach(() => {
    localStorage.removeItem('bhms:tenant:2:activity-v1');
    vi.useFakeTimers(); navigate.mockClear();
    TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:2,role:'tenant',full_name:'Maria',email:'maria@example.com' }; dashboard.token = 'tenant-token'; http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers(); });
  const refresh = (rows:unknown[] = [reminder]) => { dashboard.load(); for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/payments/reminders') ? rows : []); };
  it('shows upcoming fee reminders on the first tenant dashboard load and links the bell to Payments',() => {
    refresh(); expect(dashboard.rentReminders()).toHaveLength(1); expect(dashboard.dashboardAlerts()).toHaveLength(1);
    expect(dashboard.dashboardAlerts()[0].target).toEqual({ type:'rent_due',recordId:11,rentMonth:'2026-10' }); expect(dashboard.dashboardAlerts()[0].tab).toBe('payments');
  });
  it('does not notify repeatedly on five-second refreshes but does notify at a nearer due stage',() => {
    refresh(); refresh(); expect(dashboard.dashboardAlerts()).toHaveLength(1);
    refresh([{ ...reminder,reminder_key:'11:2026-10-20:150000:today',days_until_due:0,message:'Your room fee is due today.' }]); expect(dashboard.dashboardAlerts()).toHaveLength(2);
  });
  it('refreshes owner payment records after review without closing the selected details card', () => {
    dashboard.user = { ...dashboard.user, role:'owner' };
    const payment = { id:22, amount:1500, payment_for:'rent', payment_status:'pending', created_at:'2026-10-10' };
    dashboard.selectedPayment.set(payment); dashboard.onPaymentReviewed('Payment verified and marked paid.');
    for (const request of http.match(() => true)) request.flush([]);
    expect(dashboard.selectedPayment()).toBe(payment);
  });
  it('never loads or displays tenant rent reminders in owner dashboards',() => {
    dashboard.user = { ...dashboard.user,role:'owner' }; dashboard.load(); http.expectNone(req => req.url.endsWith('/payments/reminders')); for (const request of http.match(() => true)) request.flush([]);
    expect(dashboard.rentReminders()).toEqual([]); expect(dashboard.dashboardAlerts()).toEqual([]);
  });
  it('opens the selected booking/month for review without starting a checkout or transferring money',() => {
    refresh(); dashboard.openDashboardAlert(dashboard.dashboardAlerts()[0]); expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith([],expect.objectContaining({ queryParams:{ tab:'payments' } }));
    expect(dashboard.requestedRentPayment()).toEqual({ requestId:1,bookingId:11,rentMonth:'2026-10' }); expect(http.match(req => req.method === 'POST')).toHaveLength(0);
  });
  it('pending payments do not generate another pay-now alert and open their existing protected record',() => {
    const pending = { ...reminder,status:'pending' as const,can_pay:false,payment_id:22,payment_provider:'paymongo' }; refresh([pending]);
    expect(dashboard.dashboardAlerts()).toEqual([]); dashboard.approveRentPayment(pending); expect(dashboard.requestedRentPayment()).toBeNull(); dashboard.viewRentSubmission(pending); expect(dashboard.selectedPayment()?.id).toBe(22);
  });
  it('keeps historical rent notifications without offering a duplicate checkout after payment',() => {
    refresh(); refresh([{ ...reminder,status:'pending',can_pay:false,payment_id:22 }]); expect(dashboard.dashboardAlerts()).toHaveLength(1);
    refresh([]); expect(dashboard.rentReminders()).toEqual([]);
    dashboard.openDashboardAlert(dashboard.dashboardAlerts()[0]);
    expect(dashboard.requestedRentPayment()).toBeNull(); expect(dashboard.dashboardAlerts()[0].read).toBe(true);
    expect(http.match(req => req.method === 'POST')).toHaveLength(0);
  });
  it('does not start a full monthly checkout for a partially paid balance',() => {
    const partial = { ...reminder,status:'partial' as const,remaining_amount:500,can_pay:false }; refresh([partial]); dashboard.approveRentPayment(partial); expect(dashboard.requestedRentPayment()).toBeNull(); expect(dashboard.dashboardAlerts()).toEqual([]);
  });
  it('shows reminder errors without flooding the notification bell or initiating payment',() => {
    dashboard.load(); for (const request of http.match(() => true)) { if (request.request.url.endsWith('/payments/reminders')) request.flush({ message:'Reminder data unavailable' },{ status:503,statusText:'Unavailable' }); else request.flush([]); }
    expect(dashboard.rentReminderError()).toBe('Reminder data unavailable'); expect(dashboard.dashboardAlerts()).toEqual([]); dashboard.approveRentPayment(reminder); expect(dashboard.requestedRentPayment()).toBeNull();
  });
  it('ignores stale reminder responses from older refreshes after a newer refresh clears a paid month',() => {
    dashboard.load(); const previous = http.match(() => true); refresh([]); for (const request of previous) request.flush(request.request.url.endsWith('/payments/reminders') ? [reminder] : []);
    expect(dashboard.rentReminders()).toEqual([]); expect(dashboard.dashboardAlerts()).toEqual([]);
  });
  it('clears reminders on logout/session change and ignores old session responses',() => {
    dashboard.load(); const old = http.match(() => true); dashboard.token = ''; dashboard.ngOnChanges({ token:new SimpleChange('tenant-token','',false) });
    for (const request of old) request.flush(request.request.url.endsWith('/payments/reminders') ? [reminder] : []);
    expect(dashboard.rentReminders()).toEqual([]); expect(dashboard.requestedRentPayment()).toBeNull(); expect(dashboard.dashboardAlerts()).toEqual([]);
  });
});
