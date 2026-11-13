import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient, HttpHeaders } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PaymentAcknowledgmentComponent } from './payment-acknowledgment.component';
import { IssuedAcknowledgment, printIssuedAcknowledgment } from './issued-payment-acknowledgment';
const ack: IssuedAcknowledgment = {
  number: 'ACK-2026-00000001',
  issuedAt: '2026-11-13T02:00:00Z',
  historical: false,
  tenant: '<img src=x onerror=alert(1)>',
  owner: 'Owner Ñame',
  confirmedBy: 'Owner Ñame',
  amount: '600.00',
  method: 'cash',
  status: 'confirmed',
  items: [
    {
      paymentId: 8,
      property: 'Original property',
      room: '101',
      paymentFor: 'rent',
      period: '2026-11',
      amount: 600,
      remaining: 1400,
      paidAt: '2026-11-13T02:00:00Z',
      confirmedAt: '2026-11-13T02:00:00Z',
      status: 'paid',
      refunds: [],
    },
  ],
};
describe('Issued payment acknowledgments', () => {
  const showModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  let fixture: ComponentFixture<PaymentAcknowledgmentComponent>, http: HttpTestingController;
  const api = 'http://localhost:5000/api/payments/8/acknowledgment';
  beforeEach(() => {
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
    TestBed.configureTestingModule({
      imports: [PaymentAcknowledgmentComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(PaymentAcknowledgmentComponent);
    fixture.componentRef.setInput('paymentId', 8);
    fixture.componentRef.setInput('token', 'tenant-token');
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    http.verify({ ignoreCancelled: true });
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (showModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (close) Object.defineProperty(HTMLDialogElement.prototype, 'close', close);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });
  it('does not generate documents or fetch private data until the user opens one', () => {
    http.expectNone(api);
    fixture.componentInstance.view();
    const request = http.expectOne(api);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');
    request.flush(ack);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('ACK-2026-00000001');
    expect(root.textContent).toContain('1,400.00');
    expect(root.textContent).toContain(ack.tenant);
    expect(root.querySelector('img')).toBeNull();
  });
  it('clears the document when switching accounts and ignores a late response', () => {
    fixture.componentInstance.view();
    const old = http.expectOne(api);
    fixture.componentRef.setInput('token', 'other-user-token');
    fixture.detectChanges();
    old.flush(ack);
    expect(fixture.componentInstance.record()).toBeNull();
    expect(fixture.componentInstance.opened()).toBe(false);
  });
  it('preserves an open acknowledgment during renewal of the same session', () => {
    const token = (exp: number) => 'header.' + btoa(JSON.stringify({ sid: 'same-device', sub: 1, role: 'tenant', exp })) + '.signature';
    fixture.componentRef.setInput('token', token(1)); fixture.detectChanges();
    fixture.componentInstance.view(); http.expectOne(api).flush(ack); fixture.detectChanges();
    fixture.componentRef.setInput('token', token(2)); fixture.detectChanges();
    expect(fixture.componentInstance.record()?.number).toBe(ack.number);
    expect(fixture.componentInstance.opened()).toBe(true); http.expectNone(api);
  });
  it('keeps unavailable or failed acknowledgments retryable', () => {
    fixture.componentInstance.view();
    http.expectOne(api).flush({}, { status: 404, statusText: 'Not found' });
    expect(fixture.componentInstance.record()).toBeNull();
    expect(fixture.componentInstance.error()).toContain('try again');
    fixture.componentInstance.view();
    http.expectOne(api).flush(ack);
    expect(fixture.componentInstance.error()).toBe('');
  });
  it('shows refunds alongside the unchanged original amount and number', () => {
    fixture.componentInstance.view();
    http
      .expectOne(api)
      .flush({
        ...ack,
        status: 'refunded',
        items: [
          {
            ...ack.items[0],
            status: 'refunded',
            refunds: [{ date: '2026-11-14T02:00:00Z', reason: 'Returned by bank transfer' }],
          },
        ],
      });
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Refunded');
    expect(text).toContain('600.00');
    expect(text).toContain('ACK-2026-00000001');
    expect(text).toContain('Returned by bank transfer');
  });
  it('downloads the authenticated PDF without putting a token in the URL', () => {
    vi.useFakeTimers();
    const originalCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL'),
      originalRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:receipt'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('ACK-2026-00000001.pdf');
      expect(this.href).toBe('blob:receipt');
    });
    try {
      fixture.componentInstance.download();
      const request = http.expectOne(api + '?format=pdf');
      expect(request.request.responseType).toBe('blob');
      expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');
      request.flush(new Blob(['%PDF-fixture'], { type: 'application/pdf' }), {
        headers: new HttpHeaders({
          'Content-Disposition': 'attachment; filename="ACK-2026-00000001.pdf"',
        }),
      });
      expect(click).toHaveBeenCalledOnce();
      vi.advanceTimersByTime(30000);
      expect(revoke).toHaveBeenCalledWith('blob:receipt');
    } finally {
      if (originalCreate) Object.defineProperty(URL, 'createObjectURL', originalCreate);
      else Reflect.deleteProperty(URL, 'createObjectURL');
      if (originalRevoke) Object.defineProperty(URL, 'revokeObjectURL', originalRevoke);
      else Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });
  it('prints the server-issued snapshot safely, including partial balances and refund details', () => {
    const doc = document.implementation.createHTMLDocument('');
    const print = vi.fn();
    printIssuedAcknowledgment(ack, { document: doc, print, focus: vi.fn() } as unknown as Window);
    expect(doc.title).toContain(ack.number);
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.body.textContent).toContain(ack.tenant);
    expect(doc.body.textContent).toContain('1,400.00');
    expect(doc.body.textContent).toContain('not a tax invoice');
    expect(print).toHaveBeenCalledOnce();
  });
  it('reports blocked print windows without making a receipt request', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    fixture.componentInstance.print();
    expect(fixture.componentInstance.error()).toContain('Allow the print window');
    http.expectNone(api);
  });
});
