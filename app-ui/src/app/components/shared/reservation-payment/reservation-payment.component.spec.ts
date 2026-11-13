import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ReservationPaymentComponent } from './reservation-payment.component';
import { AuthSessionService } from '../../../services/auth-session.service';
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
    expect(fixture.nativeElement.querySelector('button').textContent).toContain('Submit receipt');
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
  it('describes the accepted non-refundable cancellation policy', () => {
    const c = fixture.componentInstance;
    c.request('cancel');
    expect(c.description()).toContain('non-refundable');
    expect(c.valid()).toBe(false);
    c.note = 'No longer moving in';
    expect(c.valid()).toBe(true);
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
