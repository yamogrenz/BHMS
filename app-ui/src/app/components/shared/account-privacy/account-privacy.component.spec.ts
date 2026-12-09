import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthSessionService } from '../../../services/auth-session.service';
import { AccountPrivacyComponent } from './account-privacy.component';
import { legalAcknowledgment, PRIVACY_NOTICE_VERSION, TERMS_OF_USE_VERSION } from '../../../services/legal-policy';
describe('Account privacy acknowledgments', () => {
  const token = signal('token-one'),
    user = signal({ id: 1 });
  let http: HttpTestingController;
  const api = 'http://localhost:5000/api/legal/acknowledgments';
  beforeEach(() => {
    token.set('token-one');
    user.set({ id: 1 });
    TestBed.configureTestingModule({
      imports: [AccountPrivacyComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: { token, user } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });
  it('loads nothing until expanded and requires separate unchecked choices before saving', async () => {
    const f = TestBed.createComponent(AccountPrivacyComponent);
    await f.whenStable();
    const c = f.componentInstance;
    http.expectNone(api);
    expect(c.privacy).toBe(false);
    expect(c.terms).toBe(false);
    c.toggled({ target: { open: true } } as unknown as Event);
    http.expectOne(api).flush([]);
    await f.whenStable();
    const boxes = f.nativeElement.querySelectorAll('input[type=checkbox]');
    expect(boxes.length).toBe(2);
    expect([...boxes].every((x: any) => !x.checked)).toBe(true);
    c.privacy = true;
    c.save();
    http.expectNone(api);
    c.terms = true;
    c.save();
    const r = http.expectOne(api);
    expect(r.request.body).toEqual({ legal: legalAcknowledgment(true, true) });
    expect(r.request.headers.get('Authorization')).toBe('Bearer token-one');
    r.flush([
      {
        document_kind: 'privacy_notice',
        document_version: PRIVACY_NOTICE_VERSION,
        acknowledged_at: '2026-11-13T00:00:00Z',
      },
      {
        document_kind: 'terms_of_use',
        document_version: TERMS_OF_USE_VERSION,
        acknowledged_at: '2026-11-13T00:00:00Z',
      },
    ]);
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Privacy Notice acknowledged');
    expect(f.nativeElement.querySelectorAll('input[type=checkbox]').length).toBe(0);
    f.destroy();
  });
  it('loads automatically in its dialog and displays recorded versions and dates', async () => {
    const f = TestBed.createComponent(AccountPrivacyComponent);
    f.componentRef.setInput('autoLoad', true);
    f.detectChanges();
    http.expectOne(api).flush([
      {
        document_kind: 'privacy_notice',
        document_version: PRIVACY_NOTICE_VERSION,
        acknowledged_at: '2026-11-13T00:00:00Z',
      },
      {
        document_kind: 'terms_of_use',
        document_version: '2026-11-13.1',
        acknowledged_at: '2026-10-13T00:00:00Z',
      },
    ]);
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Version 2026-11-13.1');
    expect(f.nativeElement.textContent).toContain('Version ' + PRIVACY_NOTICE_VERSION);
    expect(f.nativeElement.textContent).toContain('Not yet accepted');
    expect(f.componentInstance.privacy).toBe(true);
    expect(f.componentInstance.terms).toBe(false);
    f.destroy();
  });
  it('preserves choices when session details refresh for the same account', async () => {
    const f = TestBed.createComponent(AccountPrivacyComponent);
    await f.whenStable();
    const c = f.componentInstance;
    c.retry();
    http.expectOne(api).flush([]);
    c.privacy = true;
    user.set({ id: 1 });
    await f.whenStable();
    expect(c.privacy).toBe(true);
    expect(c.records()).toEqual([]);
    f.destroy();
  });
  it('discards late responses when a different user signs in', async () => {
    const f = TestBed.createComponent(AccountPrivacyComponent);
    await f.whenStable();
    const c = f.componentInstance;
    c.retry();
    const old = http.expectOne(api);
    token.set('token-two');
    user.set({ id: 2 });
    await f.whenStable();
    old.flush([
      {
        document_kind: 'privacy_notice',
        document_version: PRIVACY_NOTICE_VERSION,
        acknowledged_at: '2026-11-13',
      },
    ]);
    expect(c.records()).toBeNull();
    expect(c.privacy).toBe(false);
    c.retry();
    http.expectOne(api).flush([]);
    expect(c.records()).toEqual([]);
    f.destroy();
  });
});
