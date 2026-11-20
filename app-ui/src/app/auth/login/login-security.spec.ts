import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { LoginComponent } from './login.component';
import { AuthSessionService } from '../../services/auth-session.service';
describe('Second-factor sign-in', () => {
  const navigate = vi.fn(),
    start = vi.fn();
  beforeEach(() => {
    navigate.mockReset();
    start.mockReset();
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl: navigate } },
        {
          provide: AuthSessionService,
          useValue: { startSession: start, ownerOnboarding: () => false },
        },
      ],
    });
  });
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
  });
  it('requires verification before starting a session and preserves the challenge after an incorrect code', () => {
    const f = TestBed.createComponent(LoginComponent),
      c = f.componentInstance,
      http = TestBed.inject(HttpTestingController);
    c.form = { email: 'admin@example.test', password: 'private test password' };
    c.submit();
    http
      .expectOne('http://localhost:5000/api/auth/login')
      .flush({ mfaRequired: true, challenge: 'challenge' });
    expect(c.form.password).toBe('');
    expect(start).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    c.code = '123456';
    c.submit();
    http
      .expectOne('http://localhost:5000/api/auth/mfa/verify')
      .flush(
        { message: 'Incorrect code' },
        { status: 400, statusText: 'Bad Request' },
      );
    expect(c.challenge).toBe('challenge');
    expect(start).not.toHaveBeenCalled();
    expect(c.loading).toBe(false);
    c.code = '654321';
    c.submit();
    const verify = http.expectOne('http://localhost:5000/api/auth/mfa/verify');
    expect(verify.request.body).toEqual({
      challenge: 'challenge',
      code: '654321',
    });
    verify.flush({
      user: { id: 9, role: 'admin' },
      accessToken: 'verified-token',
    });
    expect(start).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/dashboard');
    f.destroy();
  });
  it('shows recovery codes once before continuing after enrollment', () => {
    const f = TestBed.createComponent(LoginComponent),
      c = f.componentInstance,
      http = TestBed.inject(HttpTestingController);
    c.form = { email: 'admin@example.test', password: 'private test password' };
    c.submit();
    http
      .expectOne('http://localhost:5000/api/auth/login')
      .flush({
        mfaRequired: true,
        challenge: 'enroll',
        setup: { secret: 'TEST-ONLY', uri: 'otpauth://test' },
      });
    c.code = '123456';
    c.submit();
    http
      .expectOne('http://localhost:5000/api/auth/mfa/verify')
      .flush({
        user: { id: 9, role: 'admin' },
        accessToken: 'verified-token',
        recoveryCodes: ['TEST-RECOVERY'],
      });
    expect(c.recoveryCodes).toEqual(['TEST-RECOVERY']);
    expect(start).not.toHaveBeenCalled();
    c.finish();
    expect(start).toHaveBeenCalledOnce();
    f.destroy();
  });
  it('keeps the email and blocks retries until the server cooldown ends',()=>{
    vi.useFakeTimers({toFake:['Date','setInterval','clearInterval']});
    const f=TestBed.createComponent(LoginComponent),c=f.componentInstance,http=TestBed.inject(HttpTestingController);
    try {c.form={email:'tenant@example.test',password:'correct password'};c.submit();
      http.expectOne('http://localhost:5000/api/auth/login').flush({retryAfter:10},{status:429,statusText:'Too Many Requests'});
      expect(c.form.email).toBe('tenant@example.test');expect(c.cooldown).toBe(10);expect(c.loading).toBe(false);
      c.submit();http.expectNone('http://localhost:5000/api/auth/login');
      vi.advanceTimersByTime(10000);expect(c.cooldown).toBe(0);c.submit();http.expectOne('http://localhost:5000/api/auth/login').flush({message:'Try again'},{status:503,statusText:'Unavailable'});
    }finally{f.destroy();vi.useRealTimers();}
  });
  it('uses the email challenge for risky sign-in and never starts a session before verification',()=>{
    const f=TestBed.createComponent(LoginComponent),c=f.componentInstance,http=TestBed.inject(HttpTestingController);
    c.form={email:'tenant@example.test',password:'correct password'};c.submit();
    http.expectOne('http://localhost:5000/api/auth/login').flush({emailRequired:true,challenge:'email-challenge',maskedEmail:'t***@example.test'});
    expect(start).not.toHaveBeenCalled();expect(c.form.password).toBe('');c.code='123456';c.submit();
    http.expectOne('http://localhost:5000/api/auth/login-email/verify').flush({user:{id:1,role:'tenant'},accessToken:'token'});
    expect(start).toHaveBeenCalledOnce();f.destroy();
  });

});
