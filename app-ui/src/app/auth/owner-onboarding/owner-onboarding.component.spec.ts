import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { OwnerOnboardingComponent } from './owner-onboarding.component';
import { AuthSessionService } from '../../services/auth-session.service';
import { OwnerApplication } from './owner-onboarding.service';
import { SupportService } from '../../services/support.service';
describe('Owner application flow', () => {
  const api = 'http://localhost:5000/api/auth/owner-onboarding';
  let requests: HttpTestingController;
  const state = (status = 'draft', verified = false): OwnerApplication => ({
    user: {
      id: 7,
      role: 'owner',
      email: 'owner@example.test',
      full_name: 'Owner Example',
      owner_onboarding_required: true,
      owner_verification_status: 'pending',
      ...(verified ? { email_verified_at: '2026-11-07T00:00:00Z' } : {}),
    },
    status,
    version: 0,
    reason: '',
    applicantType: 'owner',
    documents: [],
    history: [],
  });
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [OwnerOnboardingComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SupportService, useValue: { unread: () => 0 } },
      ],
    });
    requests = TestBed.inject(HttpTestingController);
    TestBed.inject(AuthSessionService).startSession(state().user, 'owner-token');
  });
  afterEach(() => {
    requests.verify();
    TestBed.resetTestingModule();
    localStorage.clear();
  });
  it('requires email verification before showing identity upload fields', async () => {
    const f = TestBed.createComponent(OwnerOnboardingComponent);
    requests.expectOne(api).flush(state());
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Send verification code');
    expect(f.nativeElement.querySelector('app-owner-document')).toBeNull();
    f.destroy();
  });
  it('requests and verifies a code, then unlocks identity fields', async () => {
    const f = TestBed.createComponent(OwnerOnboardingComponent),
      c = f.componentInstance;
    requests.expectOne(api).flush(state());
    c.requestCode();
    requests
      .expectOne(api + '/email/request')
      .flush({ challenge: 'latest-code-challenge', retryAfter: 60 });
    expect(c.remaining()).toBe(60);
    c.code = '123456';
    c.verify();
    const r = requests.expectOne(api + '/email/verify');
    expect(r.request.body).toEqual({ challenge: 'latest-code-challenge', code: '123456' });
    r.flush({});
    requests.expectOne(api).flush(state('draft', true));
    await f.whenStable();
    expect(f.nativeElement.querySelector('app-owner-document')).not.toBeNull();
    expect(c.editable()).toBe(true);
    f.destroy();
  });
  it('disables saving an unchanged draft and requires manager authorization before submit', async () => {
    const f = TestBed.createComponent(OwnerOnboardingComponent),
      c = f.componentInstance;
    requests.expectOne(api).flush(state('draft', true));
    await f.whenStable();
    expect(f.nativeElement.querySelector('app-owner-document header strong').textContent).toContain('Your government-issued ID');
    expect(f.nativeElement.textContent).toContain('A profile photo is not an ID.');
    expect(c.dirty()).toBe(false);
    c.save();
    expect(requests.match(api)).toHaveLength(0);
    c.applicantType.set('manager');
    c.identityConsent.set(true);
    await f.whenStable();
    expect(f.nativeElement.querySelectorAll('app-owner-document')).toHaveLength(2);
    expect(f.nativeElement.querySelector('app-owner-document header strong').textContent).toContain('Manager’s government-issued ID');
    expect(f.nativeElement.textContent).toContain('Signed authorization from the property owner');
    expect(f.nativeElement.textContent).toContain('The property owner’s ID is not required');
    c.document('government_id', 'data:image/png;base64,abc');
    c.accepted = true;
    c.requestSubmit();
    expect(c.confirmSubmit()).toBe(false);
    c.document('authorization', 'data:image/png;base64,abc');
    c.requestSubmit();
    expect(c.confirmSubmit()).toBe(true);
    c.confirmSubmit.set(false);
    f.destroy();
  });
  it('shows manager upload progress and keeps uploads locked until permission is given', async () => {
    const fixture = TestBed.createComponent(OwnerOnboardingComponent);
    requests.expectOne(api).flush({ ...state('draft', true), applicantType: 'manager' });
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const uploads = [...root.querySelectorAll<HTMLButtonElement>('app-owner-document .upload')];
    const submit = root.querySelector<HTMLButtonElement>('.verification-bottom .primary')!;
    expect(root.querySelector('h1')?.textContent?.trim()).toBe('Manager verification');
    expect(root.querySelector('.upload-progress')?.textContent?.trim()).toBe('0 of 2 added');
    expect(root.querySelector<HTMLDetailsElement>('.manager-account')?.open).toBe(false);
    expect(uploads).toHaveLength(2);
    expect(uploads.every(button => button.disabled)).toBe(true);

    root.querySelector<HTMLInputElement>('.identity-consent-note input')!.click();
    await fixture.whenStable();
    expect(uploads.every(button => !button.disabled)).toBe(true);
    expect(submit.disabled).toBe(true);

    fixture.componentInstance.document('government_id', 'data:image/png;base64,abc');
    await fixture.whenStable();
    expect(root.querySelector('.upload-progress')?.textContent?.trim()).toBe('1 of 2 added');
    fixture.componentInstance.document('authorization', 'data:image/png;base64,abc');
    await fixture.whenStable();
    expect(root.querySelector('.upload-progress')?.textContent?.trim()).toBe('2 of 2 added');
    expect(submit.disabled).toBe(true);
    root.querySelector<HTMLInputElement>('.verification-bottom input')!.click();
    await fixture.whenStable();
    expect(submit.disabled).toBe(false);
    fixture.destroy();
  });
  it('shows the next action for a manager after review without showing upload controls', async () => {
    const fixture = TestBed.createComponent(OwnerOnboardingComponent);
    const application = state('approved', true);
    requests.expectOne(api).flush({
      ...application,
      applicantType: 'manager',
      user: { ...application.user, owner_verification_status: 'approved' },
    });
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.approved strong')?.textContent?.trim()).toBe('Manager verification approved');
    expect(root.querySelector('.approved a')?.getAttribute('href')).toBe('/property-team');
    expect(root.querySelector('.verification-bottom, .identity-consent-note')).toBeNull();
    fixture.destroy();
  });
  it('retains draft documents on save failure and includes the application version', () => {
    const f = TestBed.createComponent(OwnerOnboardingComponent),
      c = f.componentInstance;
    requests.expectOne(api).flush(state('draft', true));
    c.identityConsent.set(true);
    c.document('government_id', 'data:image/png;base64,abc');
    c.save();
    const r = requests.expectOne(api);
    expect(r.request.body.version).toBe(0);
    expect(r.request.body.submit).toBe(false);
    r.flush({ message: 'Application changed.' }, { status: 409, statusText: 'Conflict' });
    expect(c.draft().government_id).toBeTruthy();
    expect(c.error()).toContain('changed');
    f.destroy();
  });
  it('keeps identity upload disabled without specific permission',async()=>{
    const f=TestBed.createComponent(OwnerOnboardingComponent),c=f.componentInstance;requests.expectOne(api).flush(state('draft',true));await f.whenStable();expect(c.identityConsent()).toBe(false);expect(f.nativeElement.querySelector('app-owner-document input')).toBeNull();c.document('government_id','data:image/png;base64,abc');c.save();requests.expectNone(api);expect(c.error()).toContain('permission');f.destroy();
  });
  it('shows administrator feedback and locks uploads during review', async () => {
    const f = TestBed.createComponent(OwnerOnboardingComponent),
      c = f.componentInstance;
    requests
      .expectOne(api)
      .flush({ ...state('pending', true), reason: 'We are reviewing your documents.' });
    await f.whenStable();
    expect(c.editable()).toBe(false);
    expect(f.nativeElement.textContent).toContain('Under review');
    expect(f.nativeElement.querySelector('app-owner-document input')).toBeNull();
    f.destroy();
  });
  it('opens a dedicated verification record for approved owners', async () => {
    TestBed.inject(ActivatedRoute).snapshot.fragment = 'verification-history';
    const fixture = TestBed.createComponent(OwnerOnboardingComponent);
    const application = state('approved', true);
    requests.expectOne(api).flush({
      ...application,
      user: { ...application.user, owner_verification_status: 'approved' },
      history: [{ status: 'approved', created_at: '2026-12-13T00:00:00Z', reason: 'Identity confirmed.' }],
    });
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.record-decision h2')?.textContent).toContain(application.user.full_name);
    expect(root.querySelector('.decision-status')?.textContent).toContain('Verified');
    expect(root.textContent).not.toContain('Sign out');
    expect(root.textContent).not.toContain('KALIrent Support');
    expect(root.querySelector('nav.tabs')).toBeNull();
    expect(root.querySelector('.record-timeline')?.textContent).toContain('Identity confirmed.');
    expect(root.querySelector('a[href="/dashboard"]')).not.toBeNull();
    expect(root.querySelector('app-owner-document, .steps, .photo')).toBeNull();
    fixture.destroy();
  });
  it('shows the verified manager decision even when no events are available', async () => {
    TestBed.inject(ActivatedRoute).snapshot.fragment = 'verification-history';
    const fixture = TestBed.createComponent(OwnerOnboardingComponent);
    requests.expectOne(api).flush({ ...state('approved', true), applicantType: 'manager' });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Property manager');
    expect(fixture.nativeElement.textContent).toContain('No dated updates available.');
    fixture.destroy();
  });
  it('discards local changes without altering the saved record', () => {
    const f = TestBed.createComponent(OwnerOnboardingComponent),
      c = f.componentInstance;
    requests.expectOne(api).flush(state('changes_requested', true));
    c.applicantType.set('manager');
    c.document('authorization', 'changed');
    c.discardDraft();
    expect(c.dirty()).toBe(false);
    expect(c.applicantType()).toBe('owner');
    expect(c.draft()).toEqual({});
    f.destroy();
  });
});
