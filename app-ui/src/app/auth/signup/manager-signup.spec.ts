import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { SignupComponent } from './signup.component';
import { LoginComponent } from '../login/login.component';
import { AuthSessionService } from '../../services/auth-session.service';

describe('Invitation-only manager signup',()=>{
 const token='a'.repeat(43);
 beforeEach(() => {
  sessionStorage.clear();
  history.replaceState({}, '', '/');
 });
 afterEach(() => {
  try {
   TestBed.inject(HttpTestingController).verify();
  } finally {
   TestBed.resetTestingModule();
   sessionStorage.clear();
   history.replaceState({}, '', '/');
  }
 });
 function signup(){
  TestBed.configureTestingModule({imports:[SignupComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:ActivatedRoute,useValue:{snapshot:{fragment:'invitation='+token}}},{provide:Router,useValue:{navigateByUrl:vi.fn()}}]});
  return TestBed.createComponent(SignupComponent);
 }
 it('checks the invitation before allowing account creation and locks the invited email',async()=>{
  const f=signup(),c=f.componentInstance,http=TestBed.inject(HttpTestingController);
  c.submit();http.expectNone('http://localhost:5000/api/auth/signup');
  http.expectOne('http://localhost:5000/api/property-team/invitations/preview').flush({email:'manager@example.test'});
  await f.whenStable();
  const email=f.nativeElement.querySelector('input[type="email"]') as HTMLInputElement;
  expect(email.readOnly).toBe(true);expect(email.value).toBe('manager@example.test');
  c.form.fullName='Invited Manager';c.form.phoneNumber='09123456789';c.form.password='mountain tide lanterns 7834';c.privacyAcknowledged=c.termsAccepted=true;c.submit();
  const request=http.expectOne('http://localhost:5000/api/auth/owner-onboarding/register');
  expect(request.request.body.managerInvitation).toBe(token);expect(request.request.body.role).toBe('owner');
  request.flush({challenge:'email-code'},{status:202,statusText:'Accepted'});f.destroy();
 });
 it('keeps expired or revoked invitations blocked with a clear error',async()=>{
  const f=signup(),c=f.componentInstance,http=TestBed.inject(HttpTestingController);
  http.expectOne('http://localhost:5000/api/property-team/invitations/preview').flush({message:'This invitation has expired.'},{status:409,statusText:'Conflict'});
  await f.whenStable();expect(c.errorMessage).toContain('expired');c.submit();http.expectNone('http://localhost:5000/api/auth/owner-onboarding/register');f.destroy();
 });
 it('returns an existing unverified account to its invitation after login',()=>{
  const navigate=vi.fn();sessionStorage.setItem('kalirent_manager_invitation',token);
  TestBed.configureTestingModule({imports:[LoginComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigateByUrl:navigate}},{provide:AuthSessionService,useValue:{startSession:vi.fn(),ownerOnboarding:()=>true,returnAfterLogin:()=>'/dashboard'}}]});
  const f=TestBed.createComponent(LoginComponent);f.componentInstance.pending={user:{id:1,role:'owner'} as any,accessToken:'fixture'};f.componentInstance.openSignup();expect(navigate).toHaveBeenLastCalledWith('/auth/signup#invitation='+token);f.componentInstance.finish();expect(navigate).toHaveBeenLastCalledWith('/manager-invitation');f.destroy();
 });
});
