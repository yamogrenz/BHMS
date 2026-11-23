import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { SignupComponent } from './signup.component';
import { AuthSessionService } from '../../services/auth-session.service';
describe('Account registration', () => {
  const form = {
    fullName: 'Alex Example',
    email: 'alex@example.test',
    password: 'sample-password',
    phoneNumber: '09171234567',
    role: 'tenant',
  };
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SignupComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: {snapshot:{fragment:null}} },
        { provide: Router, useValue: { navigateByUrl: vi.fn() } },
      ],
    });
  });
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
    localStorage.clear();
  });
  it('rejects short passwords consistently for both account types before sending a request', () => {
    const f = TestBed.createComponent(SignupComponent),
      c = f.componentInstance;
    for (const role of ['tenant', 'owner'] as const) {
      c.chooseRole(role);
      c.form = { ...form, role, password: '🦋'.repeat(14) };
      c.privacyAcknowledged=c.termsAccepted=true;
    c.submit();
      expect(c.errorMessage).toContain('15–128');
      TestBed.inject(HttpTestingController).expectNone(() => true);
    }
  });
  it('requires separate privacy and terms choices for both account types',()=>{
    const f=TestBed.createComponent(SignupComponent),c=f.componentInstance;
    for(const role of ['tenant','owner'] as const){c.chooseRole(role);c.form={...form,role};c.privacyAcknowledged=false;c.termsAccepted=false;c.submit();TestBed.inject(HttpTestingController).expectNone(()=>true);expect(c.errorMessage).toContain('Privacy Notice');c.privacyAcknowledged=true;c.submit();TestBed.inject(HttpTestingController).expectNone(()=>true);}
    f.destroy();
  });
  it('preserves details on failure and allows retry', async () => {
    const f = TestBed.createComponent(SignupComponent),
      c = f.componentInstance;
    c.chooseRole('tenant');
    c.form = { ...form };
    c.privacyAcknowledged=c.termsAccepted=true;
    c.submit();
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:5000/api/auth/signup')
      .flush({ message: 'Email already registered.' }, { status: 409, statusText: 'Conflict' });
    await f.whenStable();
    expect(c.errorMessage).toContain('already registered');
    expect(c.loading).toBe(false);
    expect(c.form.email).toBe(form.email);
    f.destroy();
  });
  it('keeps the optional tenant photo and skip flow', async () => {
    const f = TestBed.createComponent(SignupComponent),
      c = f.componentInstance;
    c.chooseRole('tenant');
    c.form = { ...form };
    c.privacyAcknowledged=c.termsAccepted=true;
    c.submit();
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:5000/api/auth/signup')
      .flush({challenge:'registration-code',message:'Check your email.'},{status:202,statusText:'Accepted'});
    expect(c.profileSetupToken).toBe('');
    c.code='123456';c.verifyRegistration();
    TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/auth/verify-registration').flush({user:{id:1,role:'tenant',full_name:form.fullName,email:form.email},accessToken:'verified-token',profileSetupToken:'photo-only-token'});
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Skip for now');
    expect(c.form.password).toBe('');
    c.openLogin();
    expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/auth/login');
    f.destroy();
  });
  it('creates an owner draft first without requesting ID or property documents on signup', async () => {
    const f = TestBed.createComponent(SignupComponent),
      c = f.componentInstance;
    c.chooseRole('owner');
    c.form = { ...form, role: 'owner' };
    await f.whenStable();
    expect(f.nativeElement.querySelector('input[type=file]')).toBeNull();
    c.privacyAcknowledged=c.termsAccepted=true;
    c.submit();
    const user = {
      id: 7,
      role: 'owner',
      full_name: form.fullName,
      email: form.email,
      owner_verification_status: 'pending',
      owner_application_status: 'draft',
      owner_onboarding_required: true,
    };
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:5000/api/auth/owner-onboarding/register')
      .flush({challenge:'owner-code',message:'Check your email.'},{status:202,statusText:'Accepted'});
    expect(TestBed.inject(AuthSessionService).isAuthenticated()).toBe(false);
    c.code='123456';c.verifyRegistration();
    TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/auth/verify-registration').flush({user,accessToken:'owner-draft-token'});
    expect(TestBed.inject(AuthSessionService).ownerOnboarding()).toBe(true);
    expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/owner-onboarding');
    expect(c.form.password).toBe('');
    f.destroy();
  });
  it('prevents duplicate registration submits while a request is pending', () => {
    const f = TestBed.createComponent(SignupComponent),
      c = f.componentInstance;
    c.chooseRole('owner');
    c.form = { ...form, role: 'owner' };
    c.privacyAcknowledged=c.termsAccepted=true;
    c.submit();
    c.privacyAcknowledged=c.termsAccepted=true;
    c.submit();
    const requests = TestBed.inject(HttpTestingController).match(
      'http://localhost:5000/api/auth/owner-onboarding/register',
    );
    expect(requests.length).toBe(1);
    requests[0].flush({ message: 'Try again.' }, { status: 503, statusText: 'Unavailable' });
    f.destroy();
  });
});
