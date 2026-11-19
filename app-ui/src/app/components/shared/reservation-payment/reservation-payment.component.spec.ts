import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ReservationPaymentComponent } from './reservation-payment.component';
import { AuthSessionService } from '../../../services/auth-session.service';
const dialogShow=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
beforeAll(()=>Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}}));
afterAll(()=>{if(dialogShow)Object.defineProperty(HTMLDialogElement.prototype,'showModal',dialogShow);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');});
describe('Reservation payment controls', () => {
  let fixture: ComponentFixture<ReservationPaymentComponent>, http: HttpTestingController;
  const url = 'http://localhost:5000/api/bookings/11/reservation';
  const data = {
    id: 11,
    move_in_date: '2099-12-01',
    status: 'awaiting_payment',
    reservation_state: 'unpaid',
    reservation_fee_cents: 50000,
    reservation_credit_cents: 0,
    reservation_credit_month: '',
    reservation_review_due_at: '',
    reservation_account_name: '',
    reservation_account_number: '',
    review_overdue: false,
    reservation_refund_policy: 'non_refundable',
    reservation_expires_at: '2099-11-30T10:00:00Z',
    reservation_hold_hours: 24,
    reservation_policy_note: 'Cancel before move-in.',
    can_manage: false,
    payments: [],
    history: [],
  };
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReservationPaymentComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: { token: signal('test-token') } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ReservationPaymentComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('bookingId', 11);
    fixture.detectChanges();
    http.expectOne(url).flush(data);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });
  it('shows the agreed fee, deadline, credit and accepted policy before taking action', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('500');
    expect(text).toContain('Non-refundable');
    expect(text).toContain('Pay by');
    expect(fixture.nativeElement.querySelector('button').textContent).toContain('Submit payment proof');
  });
  it('requires verification of actual funds before owners can approve a receipt', () => {
    const c = fixture.componentInstance;
    c.request('approve');
    expect(c.valid()).toBe(false);
    c.verified = true;
    expect(c.valid()).toBe(true);
    c.save();
    const r = http.expectOne(url + '/review');
    expect(r.request.body).toMatchObject({
      action: 'approve',
      receivedConfirmed: true,
      amount: 500,
      confirmAction: true,
    });
    r.flush({ saved: true });
    http.expectOne(url).flush({ ...data, status: 'confirmed', reservation_state: 'paid' });
  });
  it('requires a reason and transfer reference before recording a refund', () => {
    const c = fixture.componentInstance;
    c.request('refund');
    c.verified = true;
    c.note = 'Returned the full amount';
    expect(c.valid()).toBe(false);
    c.reference = 'REF123';
    expect(c.valid()).toBe(true);
  });
  it('opens a focused cancellation popup without sending a cancellation', () => {
    const c = fixture.componentInstance;c.request('cancel');expect(c.cancelling()).toBe(true);expect(c.action()).toBeNull();http.expectNone(url+'/cancel');
  });
  it('shows owners a pending summary with no cancellation form, using tenant-facing payment terms',()=>{
    const c=fixture.componentInstance;c.reservation.set({...data,can_manage:true,status:'pending',reservation_state:'requested'});fixture.detectChanges();
    const root=fixture.nativeElement as HTMLElement;expect(root.textContent).toContain("Applied to the tenant's first rent");expect(root.textContent).toContain('After you accept, the tenant has');expect(root.textContent).not.toContain('You will have');expect(root.querySelector('.reservation-badge')?.textContent).toContain('Awaiting your acceptance');expect(root.querySelector('.reservation-cancel')).toBeNull();expect(root.querySelector('.reservation-editor')).toBeNull();expect(root.querySelector('details')?.open).toBe(false);c.request('cancel');expect(c.cancelling()).toBe(false);http.expectNone(url+'/cancellation');
  });
  it('reserves owner cancellation for accepted bookings and preserves tenant pending cancellation',()=>{
    const c=fixture.componentInstance;
    for(const stay_type of ['monthly','transient'])for(const status of ['pending','awaiting_payment','payment_review','confirmed','checked_in','completed','cancelled','expired']){
      c.reservation.set({...data,can_manage:true,stay_type,status});expect(c.canCancel()).toBe(['awaiting_payment','payment_review','confirmed'].includes(status));
    }
    c.reservation.set({...data,can_manage:false,status:'pending'});expect(c.canCancel()).toBe(true);
  });
  it('opens owner cancellation after acceptance in a separate popup and requires an explicit confirmation',async()=>{
    const c=fixture.componentInstance;c.reservation.set({...data,can_manage:true});fixture.detectChanges();(fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.reservation-cancel')!.click();fixture.detectChanges();
    http.expectOne(url+'/cancellation').flush({allowed:true,booking_reference:'BK-OWNER',room_name:'Room 101',property_name:'Garden house',move_in_date:'2099-12-01',payment_status:'verified',paid_cents:50000,refund_cents:50000,retained_cents:0,policy:'non_refundable',policy_note:'',consequence:'The verified refund due will be PHP 500.00.',quote_token:'owner-cancel'});await fixture.whenStable();fixture.detectChanges();
    const root=fixture.nativeElement as HTMLElement;expect(c.action()).toBeNull();expect(root.querySelector('.reservation-editor')).toBeNull();expect(root.querySelector('app-booking-cancellation dialog[open]')).not.toBeNull();expect(root.textContent).toContain('fully refunded to the tenant');expect(root.textContent).toContain('Shared with the tenant');http.expectNone(url+'/cancel');root.querySelector<HTMLButtonElement>('app-booking-cancellation .action-cancel')!.click();fixture.detectChanges();expect(root.querySelector('app-booking-cancellation')).toBeNull();expect(c.reservation()?.status).toBe('awaiting_payment');
  });
  it('rejects an oversized receipt without sending an upload request', async () => {
    const c = fixture.componentInstance,
      input = document.createElement('input');
    Object.defineProperty(input, 'files', {
      value: [Object.defineProperty(new File(['photo'], 'large.png', {type:'image/png'}), 'size', {value:100 * 1024 * 1024 + 1})],
    });
    await c.choose({ target: input } as unknown as Event);
    expect(c.error()).toMatch(/valid|100 MB/);
    expect(c.proof()).toBe('');
    http.expectNone(url + '/receipt');
  });
  it('keeps the confirmation open and shows errors after a stale payment decision', () => {
    const c = fixture.componentInstance;
    c.request('approve');
    c.verified = true;
    c.confirming.set(true);
    c.save();
    http
      .expectOne(url + '/review')
      .flush({ message: 'Already reviewed.' }, { status: 409, statusText: 'Conflict' });
    expect(c.confirming()).toBe(true);
    expect(c.error()).toBe('Already reviewed.');
    expect(c.busy()).toBe(false);
  });
});
