import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MonthlyBillsComponent } from './monthly-bills.component';
import { MonthlyInvoice } from './monthly-bill';
const invoice: MonthlyInvoice = {
  key: '7:account',
  owner_id: 7,
  total: '2000.00',
  items: [
    {
      id: 'rent:11:2026-11',
      type: 'rent',
      booking_id: 11,
      room_number: '106',
      boarding_house_name: 'Garden House',
      month: '2026-11',
      amount: '1500.00',
      status: 'due_today',
      can_pay: true,
    },
    {
      id: 'utility:51',
      type: 'utility',
      booking_id: 12,
      utility_charge_id: 51,
      room_number: 'room 101',
      boarding_house_name: 'Garden House',
      month: '2026-10',
      amount: '500.00',
      status: 'unpaid',
      can_pay: true,
      electricity_cents: 20000,
      water_cents: 30000,
      tenant_count: 3,
    },
  ],
};
describe('Tenant monthly invoice', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [MonthlyBillsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(MonthlyBillsComponent);
    fixture.componentRef.setInput('user', {
      id: 2,
      role: 'tenant',
      full_name: 'Tenant',
      email: 't@example.test',
    });
    fixture.componentRef.setInput('token', 'tenant');
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    return { fixture, http, page: fixture.componentInstance };
  }
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  it('itemizes rent and utility amounts with one action and an accessible breakdown', () => {
    const { fixture, http } = setup();
    http.expectOne((req) => req.url.endsWith('/monthly-bills')).flush([invoice]);
    fixture.detectChanges();
    const root = fixture.nativeElement;
    expect(root.querySelectorAll('.pay-total-bill')).toHaveLength(1);
    expect(root.textContent).toContain('Room 106');
    expect(root.textContent).toContain('Room 101');
    expect(root.textContent).toContain('Electricity');
    expect(root.textContent).toContain('200.00');
    expect(root.textContent).toContain('300.00');
    root.querySelector('.breakdown-button').click();
    fixture.detectChanges();
    expect(root.querySelector('.invoice-breakdown').textContent).toContain('3 active tenants');
    fixture.destroy();
  });
  it('lets tenants expand bill details without changing the payment selection', () => {
    const { fixture, http, page } = setup();
    http.expectOne((req) => req.url.endsWith('/monthly-bills')).flush([invoice]);
    fixture.detectChanges();
    const toggle = fixture.nativeElement.querySelector('.invoice-lines-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(
      fixture.nativeElement.querySelector('#' + toggle.getAttribute('aria-controls')),
    ).not.toBeNull();
    expect(page.requested()).toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fixture.componentRef.setInput('highlightChargeId', 51);
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.nativeElement.querySelector('.bill-highlight')?.dataset.chargeId).toBe('51');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fixture.destroy();
  });
  it('opens only unpaid totals and routes pending receipts to details', () => {
    const { fixture, http, page } = setup();
    http
      .expectOne((req) => req.url.endsWith('/monthly-bills'))
      .flush([
        {
          ...invoice,
          total: '0.00',
          items: invoice.items.map((item) => ({
            ...item,
            status: 'pending',
            can_pay: false,
            payment_id: 91,
          })),
        },
      ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pay-total-bill').disabled).toBe(true);
    page.pay({ ...invoice, total: '0.00' });
    expect(page.requested()).toBeNull();
    page.receipt({ ...invoice.items[0], payment_id: 91 });
    fixture.detectChanges();
    http
      .expectOne((req) => req.url.endsWith('/91'))
      .flush({
        id: 91,
        amount: 2000,
        payment_for: 'combined',
        payment_status: 'pending',
        created_at: '2026-11-01',
      });
    expect(page.selected()?.id).toBe(91);
    fixture.destroy();
  });
  it('clears account data and ignores late responses', () => {
    const { fixture, http, page } = setup(),
      request = http.expectOne((req) => req.url.endsWith('/monthly-bills'));
    fixture.componentRef.setInput('token', '');
    fixture.detectChanges();
    request.flush([invoice]);
    expect(page.invoices()).toEqual([]);
    fixture.destroy();
  });
  it('blocks stale payment totals after a refresh failure', () => {
    const { fixture, http, page } = setup();
    http.expectOne((req) => req.url.endsWith('/monthly-bills')).flush([invoice]);
    page.load();
    http
      .expectOne((req) => req.url.endsWith('/monthly-bills'))
      .flush({ message: 'Bills unavailable' }, { status: 503, statusText: 'Unavailable' });
    page.pay(invoice);
    expect(page.requested()).toBeNull();
    expect(page.error()).toBe('Bills unavailable');
    fixture.destroy();
  });

  it('keeps an empty successful result visible throughout automatic polling', () => {
    vi.useFakeTimers();
    const { fixture, http, page } = setup();
    try {
      expect(page.loading()).toBe(true);
      http.expectOne(req => req.url.endsWith('/monthly-bills')).flush([]);
      fixture.detectChanges();
      const empty = fixture.nativeElement.querySelector('.invoice-empty');
      vi.advanceTimersByTime(5000); fixture.detectChanges();
      expect(page.loading()).toBe(false);
      expect(fixture.nativeElement.querySelector('.invoice-empty')).toBe(empty);
      expect(fixture.nativeElement.querySelector('app-loading-skeleton')).toBeNull();
      http.expectOne(req => req.url.endsWith('/monthly-bills')).flush([]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.invoice-empty')).toBe(empty);
    } finally { fixture.destroy(); vi.useRealTimers(); }
  });
  it('preserves the focused payment control and expanded details while receiving changed bills', () => {
    const { fixture, http, page } = setup();
    http.expectOne(req => req.url.endsWith('/monthly-bills')).flush([invoice]);
    fixture.detectChanges();
    const original = page.invoices();
    const pay = fixture.nativeElement.querySelector('.pay-total-bill') as HTMLButtonElement;
    page.toggleInvoice(page.invoices()[0]); pay.focus();
    page.load(); fixture.detectChanges();
    expect(pay.disabled).toBe(false);
    http.expectOne(req => req.url.endsWith('/monthly-bills')).flush(JSON.parse(JSON.stringify([invoice])));
    fixture.detectChanges();
    expect(page.invoices()).toBe(original);
    expect(fixture.nativeElement.querySelector('.pay-total-bill')).toBe(pay);
    expect(document.activeElement).toBe(pay);
    expect(page.expandedInvoice()).toBe(invoice.key);
    page.load();
    http.expectOne(req => req.url.endsWith('/monthly-bills')).flush([{ ...invoice, total: '2100.00' }]);
    fixture.detectChanges();
    expect(page.invoices()[0].total).toBe('2100.00');
    expect(fixture.nativeElement.querySelector('.pay-total-bill')).toBe(pay);
    expect(document.activeElement).toBe(pay);
    fixture.destroy();
  });

});
