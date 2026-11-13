import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { OwnerRecordPaymentComponent } from './owner-record-payment.component';
const options = {
  leases: [
    {
      booking_id: 11,
      tenant_name: 'Maria Tenant',
      tenant_email: 'maria@example.test',
      room_number: '101',
      boarding_house_name: 'Garden House',
      monthly_rate: '1500.00',
      start_month: '2026-01',
      end_month: '2027-12',
    },
  ],
  balances: [],
  utilities: [
    {
      id: 5,
      booking_id: 11,
      tenant_name: 'Maria Tenant',
      tenant_email: 'maria@example.test',
      room_number: '101',
      boarding_house_name: 'Garden House',
      billing_month: '2026-10',
      amount: '300.00',
    },
  ],
};
describe('owner recorded payments', () => {
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  beforeAll(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    });
  });
  afterAll(() => {
    if (show) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', show);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (close) Object.defineProperty(HTMLDialogElement.prototype, 'close', close);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });
  async function setup() {
    await TestBed.configureTestingModule({
      imports: [OwnerRecordPaymentComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(OwnerRecordPaymentComponent);
    fixture.componentRef.setInput('token', 'owner-token');
    fixture.detectChanges();
    const api = TestBed.inject(HttpTestingController),
      component = fixture.componentInstance;
    component.open();
    api.expectOne('http://localhost:5000/api/payments/record').flush(options);
    fixture.detectChanges();
    return { fixture, api, component };
  }
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
  });
  it('keeps the payment draft and sends nothing when final confirmation is cancelled', async () => {
    const {component,api}=await setup();component.tenantEmail='maria@example.test';component.kind='rent';component.selectKind();component.bookingId='11';component.selectLease();component.month='2026-10';component.method='cash';component.confirmed=true;
    component.submit();api.expectNone(req=>req.method==='POST');
    component.requestSubmit();expect(component.confirming()).toBe(true);api.expectNone(req=>req.method==='POST');
    component.cancelConfirmation();component.submit();api.expectNone(req=>req.method==='POST');
    expect(component.month).toBe('2026-10');expect(component.confirmed).toBe(true);
  });
  it('starts without a tenant, bill or method selected and requires explicit choices before recording', async () => {
    const { fixture, api, component } = await setup();
    expect(component.tenantEmail).toBe('');
    expect(fixture.nativeElement.querySelector('select[name=tenant]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('select[name=month]')).not.toBeNull();
    expect(component.kind).toBe('');
    expect(component.method).toBe('');
    expect(component.bookingId).toBe('');
    expect(component.chargeId).toBe('');
    expect(component.month).toBe('');
    expect(component.selected()).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.record-payment-summary')).toBeNull();
    component.confirmed = true;
    component.requestSubmit();component.submit();
    api.expectNone((request) => request.method === 'POST');
    component.tenantEmail = 'maria@example.test';
    component.kind = 'rent';
    component.selectKind();
    component.bookingId = '11';
    component.selectLease();
    expect(component.month).toBe('');
    component.method = 'cash';
    expect(component.valid()).toBe(false);
    component.month = '2026-10';
    component.confirmed = true;
    expect(component.valid()).toBe(true);
    const saved = vi.fn();
    component.recorded.subscribe(saved);
    component.requestSubmit();component.submit();
    component.requestSubmit();component.submit();
    fixture.detectChanges();
    const request = api.expectOne('http://localhost:5000/api/payments/record');
    expect(request.request.headers.get('Authorization')).toBe('Bearer owner-token');
    expect(request.request.body).toMatchObject({
      bookingId: '11',
      rentMonth: '2026-10',
      amount: '1500.00',
      paymentMethod: 'cash',
      receivedConfirmed: true,
    });
    expect(request.request.body.proofImage).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.record-payment-submit').disabled).toBe(true);
    request.flush({ id: 91, payment_status: 'paid' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('dialog').open).toBe(false);
    expect(saved).toHaveBeenCalledOnce();
  });
  it('uses the remaining balance and blocks already paid months or pending tenant receipts', async () => {
    const { component } = await setup();
    component.tenantEmail = 'maria@example.test';
    component.kind = 'rent';
    component.bookingId = '11';
    component.method = 'cash';
    component.month = '2026-10';
    component.confirmed = true;
    component.options.set({
      ...options,
      balances: [{ booking_id: 11, rent_month: '2026-10', paid: '500.00', pending: false }],
    });
    expect(component.amount()).toBe(1000);
    component.options.set({
      ...options,
      balances: [{ booking_id: 11, rent_month: '2026-10', paid: '1500.00', pending: false }],
    });
    expect(component.valid()).toBe(false);
    component.options.set({
      ...options,
      balances: [{ booking_id: 11, rent_month: '2026-10', paid: '0', pending: true }],
    });
    expect(component.valid()).toBe(false);
  });
  it('links utility payments to the individual charge and preserves the draft on a rejected write', async () => {
    const { api, component, fixture } = await setup();
    component.tenantEmail = 'maria@example.test';
    component.kind = 'utility';
    component.selectKind();
    component.bookingId = '11';
    component.month = '2026-10';
    component.selectMonth();
    component.method = 'cash';
    component.confirmed = true;
    component.requestSubmit();component.submit();
    const request = api.expectOne('http://localhost:5000/api/payments/record');
    expect(request.request.body).toMatchObject({
      utilityChargeId: '5',
      paymentFor: 'utility',
      amount: '300.00',
    });
    request.flush(
      { message: 'This bill already has a payment.' },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();
    expect(component.busy()).toBe(false);
    expect(component.error()).toContain('already has');
    expect(fixture.nativeElement.querySelector('dialog').open).toBe(true);
  });
  it('clears the tenant, bill, month and consent when the payment type changes', async () => {
    const { component } = await setup();
    component.tenantEmail = 'maria@example.test';
    component.kind = 'rent';
    component.bookingId = '11';
    component.month = '2026-10';
    component.confirmed = true;
    component.selectLease();
    expect(component.month).toBe('');
    expect(component.confirmed).toBe(false);
    component.month = '2026-10';
    component.confirmed = true;
    component.chargeId = '5';
    component.tenantEmail = 'maria@example.test';
    component.kind = 'utility';
    component.selectKind();
    expect(component.bookingId).toBe('');
    expect(component.chargeId).toBe('');
    expect(component.month).toBe('');
    expect(component.confirmed).toBe(false);
    expect(component.valid()).toBe(false);
    component.tenantEmail = 'maria@example.test';
    component.kind = 'rent';
    component.bookingId = '11';
    component.month = '2026-10';
    component.confirmed = true;
    component.method = '';
    expect(component.valid()).toBe(false);
  });
  it('filters rooms and billing months to the chosen tenant and clears stale billing choices', async () => {
    const { component } = await setup();
    component.options.set({
      ...options,
      leases: [
        ...options.leases,
        {
          ...options.leases[0],
          booking_id: 22,
          tenant_email: 'other@example.test',
          tenant_name: 'Other Tenant',
          start_month: '2026-09',
          end_month: '2026-12',
        },
      ],
    });
    expect(component.tenants().length).toBe(2);
    component.tenantEmail = 'maria@example.test';
    component.kind = 'rent';
    component.selectTenant();
    expect(component.roomsForTenant().map((room) => room.booking_id)).toEqual([11]);
    component.bookingId = '11';
    component.month = '2026-10';
    component.confirmed = true;
    expect(component.monthChoices()).toContain('2026-01');
    expect(component.monthChoices()).toContain('2027-12');
    component.tenantEmail = 'other@example.test';
    component.selectTenant();
    expect(component.bookingId).toBe('');
    expect(component.month).toBe('');
    expect(component.confirmed).toBe(false);
    expect(component.roomsForTenant().map((room) => room.booking_id)).toEqual([22]);
    component.bookingId = '22';
    expect(component.monthChoices().sort()).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    component.month = '2026-08';
    expect(component.billingReady()).toBe(false);
    component.kind = 'utility';
    component.selectKind();
    expect(component.roomsForTenant()).toEqual([]);
    component.tenantEmail = 'maria@example.test';
    component.bookingId = '11';
    expect(component.monthChoices()).toEqual(['2026-10']);
    component.month = '2026-10';
    component.selectMonth();
    expect(component.chargeId).toBe('5');
    expect(component.amount()).toBe(300);
  });
  it('shows paid and pending month labels without enabling duplicate payments', async () => {
    const { component } = await setup();
    component.tenantEmail = 'maria@example.test';
    component.kind = 'rent';
    component.bookingId = '11';
    component.options.set({
      ...options,
      balances: [
        { booking_id: 11, rent_month: '2026-10', paid: '1500.00', pending: false },
        { booking_id: 11, rent_month: '2026-11', paid: '0', pending: true },
        { booking_id: 11, rent_month: '2026-12', paid: '500', pending: false },
      ],
    });
    expect(component.monthStatus('2026-10')).toBe('Paid');
    expect(component.monthStatus('2026-11')).toBe('Pending review');
    expect(component.monthStatus('2026-12')).toBe('Partly paid');
    component.month = '2026-12';
    expect(component.alreadyPaid()).toBe(500);
    expect(component.amount()).toBe(1000);
  });
  it('ignores an old request after closing the form', async () => {
    const { api, component } = await setup();
    component.close();
    component.open();
    const request = api.expectOne('http://localhost:5000/api/payments/record');
    component.close();
    request.flush(options);
    expect(component.loading()).toBe(true);
    expect(component.dialog.nativeElement.open).toBe(false);
  });

  it('records the selected tenant deposit without requiring a rent month',async()=>{
    const {component,api,fixture}=await setup();component.kind='deposit';component.selectKind();
    api.expectOne('http://localhost:5000/api/payments/deposits').flush([{...options.leases[0],amount:'3000.00',can_pay:true,payment_status:'unpaid'}]);
    expect(component.bookingId).toBe('');expect(component.valid()).toBe(false);component.tenantEmail='maria@example.test';component.bookingId='11';component.method='cash';fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[name=month]')).toBeNull();expect(component.amount()).toBe(3000);expect(component.valid()).toBe(false);
    component.confirmed=true;expect(component.valid()).toBe(true);component.requestSubmit();component.submit();component.requestSubmit();component.submit();
    const request=api.expectOne('http://localhost:5000/api/payments/deposits/11/record');expect(request.request.body).toMatchObject({bookingId:'11',amount:'3000.00',paymentFor:'deposit',rentMonth:'',receivedConfirmed:true});request.flush({id:123,payment_status:'paid'});expect(component.busy()).toBe(false);
  });
  it.each(['pending','paid','refunded'])('blocks settled or pending %s deposits in the cash form',async status=>{
    const {component,api}=await setup();component.kind='deposit';component.selectKind();api.expectOne('http://localhost:5000/api/payments/deposits').flush([{...options.leases[0],amount:'3000.00',can_pay:false,payment_status:status}]);component.tenantEmail='maria@example.test';component.bookingId='11';component.method='cash';component.confirmed=true;expect(component.valid()).toBe(false);component.requestSubmit();component.submit();api.expectNone(req=>req.method==='POST');
  });

});
