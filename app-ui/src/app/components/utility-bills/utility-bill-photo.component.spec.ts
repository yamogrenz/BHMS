import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { UtilityBillPhotoComponent } from './utility-bill-photo.component';
describe('Private utility bill photos', () => {
  let http: HttpTestingController;
  const source = '/api/payments/utilities/bills/1/photos/electricity';
  beforeEach(() => {
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => 'blob:bill-photo');
        static override revokeObjectURL = vi.fn();
      },
    );
    TestBed.configureTestingModule({
      imports: [UtilityBillPhotoComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify({ ignoreCancelled: true });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });
  it('downloads only on demand using an authorization header and revokes the object URL', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:bill-photo'),
      revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const f = TestBed.createComponent(UtilityBillPhotoComponent);
    f.componentRef.setInput('source', source);
    f.componentRef.setInput('token', 'owner-token');
    f.detectChanges();
    http.expectNone(() => true);
    f.componentInstance.view();
    const r = http.expectOne('http://localhost:5000' + source);
    expect(r.request.headers.get('Authorization')).toBe('Bearer owner-token');
    expect(r.request.responseType).toBe('blob');
    r.flush(new Blob(['webp'], { type: 'image/webp' }));
    expect(create).toHaveBeenCalled();
    expect(f.componentInstance.preview()).toBe('blob:bill-photo');
    f.destroy();
    expect(revoke).toHaveBeenCalledWith('blob:bill-photo');
  });
  it('cancels a private download when the account changes', () => {
    const f = TestBed.createComponent(UtilityBillPhotoComponent);
    f.componentRef.setInput('source', source);
    f.componentRef.setInput('token', 'first-token');
    f.detectChanges();
    f.componentInstance.view();
    const r = http.expectOne('http://localhost:5000' + source);
    f.componentRef.setInput('token', 'second-token');
    f.detectChanges();
    expect(r.cancelled).toBe(true);
    expect(f.componentInstance.preview()).toBe('');
    expect(f.componentInstance.enlarged()).toBe(false);
    f.destroy();
  });
  it('never sends credentials to an arbitrary attachment URL', () => {
    const f = TestBed.createComponent(UtilityBillPhotoComponent);
    f.componentRef.setInput('source', 'https://elsewhere.example/photo');
    f.componentRef.setInput('token', 'owner-token');
    f.detectChanges();
    f.componentInstance.view();
    http.expectNone(() => true);
    expect(f.componentInstance.error()).toContain('Could not open');
    f.destroy();
  });
});
