import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TenantPaymentsComponent } from './tenant-payments.component';
import { Payment } from '../payment';
import { RentReminder } from '../rent-reminder';

describe('Tenant payment history', () => {
  const records: Payment[] = [
    {
      id: 1,
      public_reference:'PAY-1234567890ABCDEF12345678',
      amount: 1500,
      payment_for: 'rent',
      payment_status: 'pending',
      created_at: '2026-10-20',
      room_number: 'room 101',
      boarding_house_name: 'Garden House',
      reference_number: 'ABC123456',
      rent_month: '2026-10',
    },
    {
      id: 2,
      amount: 2000,
      payment_for: 'rent',
      payment_status: 'paid',
      created_at: '2026-10-22',
      room_number: '102',
      boarding_house_name: 'Tigayon House',
      reference_number: 'BANK456789',
      rent_month: '2026-09',
    },
  ];
  const create = () => {
    TestBed.configureTestingModule({
      imports: [TenantPaymentsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(TenantPaymentsComponent);
    fixture.componentRef.setInput('user', {
      id: 2,
      role: 'tenant',
      full_name: 'Tenant',
      email: 'tenant@example.test',
    });
    fixture.componentRef.setInput('token', 'test-token');
    fixture.componentRef.setInput('records', records);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:5000/api/payments/monthly-bills')
      .flush([]);
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:5000/api/payments/deposits')
      .flush([]);
    return fixture;
  };
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  it('combines property, room, reference and billing-month searches with payment status', () => {
    const fixture = create(),
      page = fixture.componentInstance;
    page.search.set('pay-1234567890abcdef12345678');
    expect(page.filtered().map(p=>p.id)).toEqual([1]);
    page.search.set('garden');
    expect(page.filtered().map((p) => p.id)).toEqual([1]);
    page.status.set('paid');
    expect(page.filtered()).toEqual([]);
    page.search.set('bank456');
    expect(page.filtered().map((p) => p.id)).toEqual([2]);
    page.search.set('2026-09');
    expect(page.filtered().map((p) => p.id)).toEqual([2]);
    page.reset();
    expect(page.filtered()).toEqual(records);
    expect(page.counts()).toEqual({ pending: 1, paid: 1, declined: 0 });
    fixture.destroy();
  });
  it('opens the original payment from a record click without issuing a payment write', async () => {
    const fixture = create();
    await fixture.whenStable();
    const selected: unknown[] = [];
    fixture.componentInstance.recordSelected.subscribe((value) => selected.push(value));
    fixture.nativeElement.querySelector('.tenant-payment-desktop tbody tr').click();
    expect(selected).toHaveLength(1);
    expect((selected[0] as { payment: Payment }).payment).toBe(records[0]);
    expect(TestBed.inject(HttpTestingController).match((req) => req.method !== 'GET')).toHaveLength(
      0,
    );
    expect(fixture.nativeElement.textContent).not.toContain('Room room 101');
    fixture.destroy();
  });
  it('searches inline independently from the status-only filter panel', async () => {
    const fixture = create();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const toggle = root.querySelector<HTMLButtonElement>('.payment-search-toggle')!;
    toggle.click();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const input = root.querySelector<HTMLInputElement>('.payment-history-search')!;
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(input);
    input.value = 'Garden';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    expect(fixture.componentInstance.filtered().map((p) => p.id)).toEqual([1]);
    root.querySelector<HTMLButtonElement>('.filter-summary')!.click();
    await fixture.whenStable();
    const panel = root.querySelector('[role="dialog"]')!;
    expect(panel.querySelector('input')).toBeNull();
    expect(panel.querySelector('select')).not.toBeNull();
    fixture.componentInstance.status.set('paid');
    await fixture.whenStable();
    expect(fixture.componentInstance.filtered()).toEqual([]);
    panel.querySelector<HTMLButtonElement>('.filter-reset')!.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.search()).toBe('Garden');
    expect(fixture.componentInstance.filtered().map((p) => p.id)).toEqual([1]);
    panel.querySelector<HTMLButtonElement>('.filter-close')!.click();
    await fixture.whenStable();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(root.querySelector('.payment-history-search')).toBeNull();
    expect(document.activeElement).toBe(toggle);
    toggle.click();
    await fixture.whenStable();
    expect(root.querySelector<HTMLInputElement>('.payment-history-search')!.value).toBe('Garden');
    fixture.destroy();
  });
  it('keeps the history utility bar and one-time deposits separate from monthly bills', async () => {
    const fixture = create();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.monthly-balance')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.tenant-payment-filters')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.rent-approve-button')).toBeNull();
    expect(fixture.nativeElement.querySelector('.pay-room-fee')).toBeNull();
    fixture.destroy();
  });
});
