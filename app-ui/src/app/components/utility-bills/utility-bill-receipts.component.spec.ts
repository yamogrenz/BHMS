import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { UtilityBillReceiptsComponent } from './utility-bill-receipts.component';
describe('Utility bill supporting receipts', () => {
  let http: HttpTestingController;
  const api = 'http://localhost:5000/api/payments/utilities/charges/51';
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [UtilityBillReceiptsComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify({ ignoreCancelled: true });
    TestBed.resetTestingModule();
  });
  it('loads references only after the tenant requests the supporting receipts', () => {
    const f = TestBed.createComponent(UtilityBillReceiptsComponent);
    f.componentRef.setInput('chargeId', 51);
    f.componentRef.setInput('token', 'tenant-token');
    f.detectChanges();
    http.expectNone(() => true);
    f.componentInstance.toggle();
    const r = http.expectOne(api);
    expect(r.request.headers.get('Authorization')).toBe('Bearer tenant-token');
    r.flush({ electricity_receipt_url: '/api/payments/utilities/bills/2/photos/electricity' });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Electricity bill receipt');
    http.expectNone(() => true);
    f.destroy();
  });
  it('discards metadata and cancels downloads when the account changes', () => {
    const f = TestBed.createComponent(UtilityBillReceiptsComponent);
    f.componentRef.setInput('chargeId', 51);
    f.componentRef.setInput('token', 'old');
    f.detectChanges();
    f.componentInstance.toggle();
    const r = http.expectOne(api);
    f.componentRef.setInput('token', 'new');
    f.detectChanges();
    expect(r.cancelled).toBe(true);
    expect(f.componentInstance.photos()).toBeNull();
    expect(f.componentInstance.expanded()).toBe(false);
    f.destroy();
  });
});
