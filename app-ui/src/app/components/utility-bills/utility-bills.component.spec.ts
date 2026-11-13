import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UtilityBillsComponent } from './utility-bills.component';
import { RoomPaymentsComponent } from '../room-payments/room-payments.component';
const api = 'http://localhost:5000/api/payments/utilities';
describe('Room utility billing', () => {
  let fixture: ComponentFixture<UtilityBillsComponent>, http: HttpTestingController;
  const tenants = [2, 3, 4].map((id) => ({
    tenant_id: id,
    tenant_name: 'Tenant ' + id,
    lease_id: id,
    booking_id: id,
  }));
  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [UtilityBillsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    await TestBed.compileComponents();
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    fixture?.destroy();
    http.verify();
  });
  const create = (role = 'owner') => {
    fixture = TestBed.createComponent(UtilityBillsComponent);
    fixture.componentRef.setInput('user', {
      id: role === 'owner' ? 7 : 2,
      role,
      full_name: 'User',
      email: 'user@example.test',
    });
    fixture.componentRef.setInput('token', 'test');
    fixture.detectChanges();
    http.expectOne(api).flush([]);
    return fixture.componentInstance;
  };
  const open = () => {
    const page = create();
    page.open();
    http.expectOne(api + '/rooms').flush([
      { id: 1, room_number: '101', boarding_house_name: 'House', tenants },
      { id: 2, room_number: '102', boarding_house_name: 'House', tenants: [] },
    ]);
    page.roomId = '1';
    page.month = '2026-10';
    page.electricity = 1000;
    page.water = 500;
    fixture.detectChanges();
    return page;
  };
  it('searches by a tenant without hiding roommates or changing the bill split', () => {
    const page = create();
    page.workspace = true;
    const charge = {
      id: 1,
      bill_id: 3,
      booking_id: 2,
      tenant_name: 'Maria',
      tenant_id: 2,
      room_number: '101',
      boarding_house_name: 'House',
      billing_month: '2026-10',
      created_at: '2026-11-02',
      tenant_count: 2,
      amount: '250.00',
      electricity_cents: 15000,
      water_cents: 10000,
      room_electricity_cents: 30000,
      room_water_cents: 20000,
      payment_status: 'unpaid',
    };
    page.charges.set([charge, { ...charge, id: 2, tenant_id: 3, tenant_name: 'Alex' }]);
    page.searchFilter = 'maria';
    page.monthFilter = '2026-10';
    expect(page.bills()).toHaveLength(1);
    expect(page.participants(3)).toHaveLength(2);
    page.monthFilter = '2026-11';
    expect(page.bills()).toHaveLength(0);
    page.monthFilter = '2026-10';
    page.searchFilter = 'not-found';
    expect(page.bills()).toHaveLength(0);
  });
  it('reviews three actual tenants and waits for explicit issuance before creating invoices', () => {
    const page = open();
    page.review();
    fixture.detectChanges();
    expect(page.reviewing()).toBe(true);
    expect(page.shares().map((share) => share.total)).toEqual([500, 500, 500]);
    http.expectNone((req) => req.method === 'POST');
    page.issue();
    const req = http.expectOne(api);
    expect(req.request.body).toEqual({
      roomId: 1,
      billingMonth: '2026-10',
      electricity: 1000,
      water: 500,
      expectedTenantIds: [2, 3, 4],
    });
    req.flush({ id: 1, tenant_count: 3 });
    http.expectOne(api).flush([]);
    expect(page.opened()).toBe(false);
  });
  it('waits for photo preparation, preserves photos for review and submits them with the bill', () => {
    const page = open();
    page.setPhotoReading('electricity', true);
    page.review();
    expect(page.reviewing()).toBe(false);
    page.setPhotoReading('electricity', false);
    page.setPhoto('electricity', 'data:image/png;base64,fixture');
    page.review();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-utility-bill-photo')).not.toBeNull();
    page.issue();
    const request = http.expectOne(api);
    expect(request.request.body.photos).toEqual({ electricity: 'data:image/png;base64,fixture' });
    request.flush({ id: 1 });
    http.expectOne(api).flush([]);
    expect(page.photos()).toEqual({});
  });
  it('discards selected photos when the creation form is cancelled', () => {
    const page = open();
    page.setPhoto('water', 'data:image/png;base64,fixture');
    page.close();
    expect(page.photos()).toEqual({});
    expect(page.opened()).toBe(false);
  });
  it('blocks vacant-room and invalid amount review without generating any charges', () => {
    const page = open();
    page.roomId = '2';
    page.review();
    expect(page.reviewing()).toBe(false);
    expect(page.formError()).toContain('active tenants');
    page.roomId = '1';
    page.electricity = 1.001;
    page.review();
    expect(page.reviewing()).toBe(false);
    http.expectNone((req) => req.method === 'POST');
  });
  it('keeps a rejected duplicate bill review open and displays the backend explanation', () => {
    const page = open();
    page.review();
    page.issue();
    http
      .expectOne(api)
      .flush({ message: 'A bill already exists.' }, { status: 409, statusText: 'Conflict' });
    expect(page.opened()).toBe(true);
    expect(page.busy()).toBe(false);
    expect(page.formError()).toContain('already exists');
  });
  it('uses a charge identifier to request a utility receipt instead of starting a rent payment', () => {
    const page = create('tenant');
    const charge = {
      id: 9,
      bill_id: 1,
      booking_id: 3,
      tenant_name: 'Tenant',
      tenant_id: 2,
      room_number: '101',
      boarding_house_name: 'House',
      billing_month: '2026-10',
      tenant_count: 3,
      amount: '500.00',
      electricity_cents: 33334,
      water_cents: 16666,
      room_electricity_cents: 100000,
      room_water_cents: 50000,
      payment_status: 'unpaid',
    };
    page.pay(charge);
    expect(page.requestedPayment()?.utilityChargeId).toBe(9);
    expect(page.canPay({ ...charge, payment_status: 'pending' })).toBe(false);
    expect(page.canPay({ ...charge, payment_status: 'paid' })).toBe(false);
    expect(page.canPay({ ...charge, payment_status: 'failed' })).toBe(true);
  });
  it('shares owner workspace filters without refetching or resetting a bill draft', () => {
    const page = create();
    const charge = {
      id: 1,
      bill_id: 1,
      booking_id: 11,
      tenant_id: 2,
      tenant_name: 'Tenant',
      room_number: '101',
      boarding_house_name: 'House',
      billing_month: '2026-10',
      created_at: '2026-10-20T10:00:00Z',
      tenant_count: 1,
      amount: '300.00',
      electricity_cents: 20000,
      water_cents: 10000,
      room_electricity_cents: 20000,
      room_water_cents: 10000,
      payment_status: 'pending',
      payment_id: 91,
    };
    page.charges.set([
      charge,
      {
        ...charge,
        id: 2,
        bill_id: 2,
        booking_id: 12,
        room_number: '102',
        boarding_house_name: 'Other house',
        payment_id: 92,
      },
    ]);
    fixture.componentRef.setInput('workspace', true);
    fixture.componentRef.setInput('propertyFilter', 'House');
    fixture.detectChanges();
    expect(page.expanded()).toBe(true);
    expect(page.bills().map((bill) => bill.bill_id)).toEqual([1]);
    page.opened.set(true);
    page.electricity = 1000;
    fixture.componentRef.setInput('roomFilter', '102');
    fixture.detectChanges();
    expect(page.bills()).toEqual([]);
    expect(page.opened()).toBe(true);
    expect(page.electricity).toBe(1000);
    http.expectNone(api);
    page.roomFilter = 'all';
    page.propertyFilter = 'all';
    page.monthFilter = '2026-09';
    expect(page.bills()).toEqual([]);
    page.monthFilter = '2026-10';
    page.paymentIdsFilter = [92];
    expect(page.bills().map((bill) => bill.bill_id)).toEqual([2]);
    page.paymentIdsFilter = null;
    page.bookingFilter = 11;
    expect(page.bills().map((bill) => bill.bill_id)).toEqual([1]);
    page.workspace = false;
    expect(page.bills().length).toBe(2);
  });
});

describe('Utility receipts use the existing manual verification flow', () => {
  let fixture: ComponentFixture<RoomPaymentsComponent>, http: HttpTestingController;
  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [RoomPaymentsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    await TestBed.compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RoomPaymentsComponent);
    fixture.componentRef.setInput('user', {
      id: 2,
      role: 'tenant',
      full_name: 'Tenant',
      email: 'tenant@example.test',
    });
    fixture.componentRef.setInput('token', 'test');
    fixture.componentRef.setInput('hideToolbar', true);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture?.destroy();
    http.verify();
  });
  it('locks the invoice month and submits only to the utility charge endpoint', async () => {
    fixture.componentRef.setInput('requestedUtility', { requestId: 1, utilityChargeId: 9 });
    fixture.detectChanges();
    http.expectOne(api + '/charges/9').flush({
      id: 9,
      booking_id: 3,
      room_number: '101',
      boarding_house_name: 'House',
      billing_month: '2026-10',
      amount: '500.00',
      electricity_cents: 33334,
      water_cents: 16666,
      payment_status: 'unpaid',
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type=month]').disabled).toBe(true);
    expect(fixture.componentInstance.rentMonth).toBe('2026-10');
    fixture.componentInstance.proof.set('data:image/png;base64,receipt');
    fixture.componentInstance.requestSubmit();
    const req = http.expectOne(api + '/charges/9/receipt');
    expect(req.request.body.paymentFor).toBe('utility');
    expect(req.request.body.amount).toBe(500);
    req.flush({ id: 100 });
    expect(fixture.componentInstance.mode()).toBeNull();
    http.expectNone('http://localhost:5000/api/payments');
  });
  it('blocks an invoice that already has a pending receipt', () => {
    fixture.componentRef.setInput('requestedUtility', { requestId: 1, utilityChargeId: 9 });
    fixture.detectChanges();
    http.expectOne(api + '/charges/9').flush({ id: 9, payment_status: 'pending' });
    expect(fixture.componentInstance.options()).toEqual([]);
    expect(fixture.componentInstance.error()).toContain('pending');
    fixture.componentInstance.requestSubmit();
    http.expectNone((req) => req.method === 'POST');
  });
});
