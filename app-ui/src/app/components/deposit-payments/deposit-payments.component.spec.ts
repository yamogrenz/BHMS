import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DepositPaymentsComponent, DepositBalance } from './deposit-payments.component';
describe('One-time deposit balances', () => {
  const row: DepositBalance = {
    booking_id: 11,
    room_number: '101',
    boarding_house_name: 'Garden House',
    deposit_amount: '3000.00',
    amount: '3000.00',
    paid_amount: '0.00',
    payment_status: 'unpaid',
    payment_id: null,
    can_pay: true,
  };
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const panel = TestBed.runInInjectionContext(() => new DepositPaymentsComponent());
    panel.user = { id: 2, role: 'tenant', full_name: 'Maria', email: 'maria@example.test' };
    panel.token = 'tenant';
    const api = TestBed.inject(HttpTestingController);
    panel.ngOnChanges();
    return { panel, api };
  }
  it('opens only payable deposits and uses the recorded receipt for settled balances', () => {
    const { panel, api } = setup();
    api.expectOne((req) => req.url.endsWith('/deposits')).flush([row]);
    panel.pay(row);
    expect(panel.requested()?.bookingId).toBe(11);
    panel.requested.set(null);
    panel.pay({ ...row, can_pay: false });
    expect(panel.requested()).toBeNull();
    panel.view({ ...row, payment_id: 91, payment_status: 'pending', can_pay: false });
    expect(panel.selected()).toMatchObject({ id: 91, payment_for: 'deposit', booking_id: 11 });
    panel.ngOnDestroy();
    api.verify();
  });
  it('clears the previous account and ignores its late response', () => {
    const { panel, api } = setup(),
      old = api.expectOne((req) => req.url.endsWith('/deposits'));
    panel.token = '';
    panel.ngOnChanges();
    old.flush([row]);
    expect(panel.rows()).toEqual([]);
    expect(panel.requested()).toBeNull();
    panel.ngOnDestroy();
    api.verify();
  });
  it('shows API failures and blocks stale pay actions until balances reload', () => {
    const { panel, api } = setup();
    api.expectOne((req) => req.url.endsWith('/deposits')).flush([row]);
    panel.load();
    api
      .expectOne((req) => req.url.endsWith('/deposits'))
      .flush({ message: 'Balance unavailable' }, { status: 503, statusText: 'Unavailable' });
    panel.pay(row);
    expect(panel.requested()).toBeNull();
    expect(panel.error()).toBe('Balance unavailable');
    panel.load();
    api.expectOne((req) => req.url.endsWith('/deposits')).flush([]);
    expect(panel.error()).toBe('');
    expect(panel.rows()).toEqual([]);
    panel.ngOnDestroy();
    api.verify();
  });
});
