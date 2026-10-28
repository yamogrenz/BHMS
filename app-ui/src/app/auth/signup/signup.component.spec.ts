import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { SignupComponent } from './signup.component';

describe('Responsive signup flow',()=>{
  const form={fullName:'Alex Example',email:'alex@example.test',password:'sample-password',phoneNumber:'09171234567',role:'tenant'};
  beforeEach(()=>TestBed.configureTestingModule({imports:[SignupComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigateByUrl:vi.fn()}}]}));
  afterEach(()=>TestBed.inject(HttpTestingController).verify());
  it('renders failed signup feedback and allows retry without another interaction',async()=>{
    const fixture=TestBed.createComponent(SignupComponent);fixture.componentInstance.chooseRole('tenant');fixture.componentInstance.form={...form};await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement;root.querySelector<HTMLButtonElement>('.primary')!.click();await fixture.whenStable();
    TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/auth/signup').flush({message:'This email address is already registered.'},{status:409,statusText:'Conflict'});await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('already registered');expect(root.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(false);fixture.destroy();
  });
  it('preserves account information while returning from verification and resets steps on role selection',()=>{
    const fixture=TestBed.createComponent(SignupComponent),signup=fixture.componentInstance;signup.chooseRole('owner');signup.form={...form,role:'owner'};signup.next();expect(signup.step()).toBe(2);signup.previous();expect(signup.form.fullName).toBe(form.fullName);
    signup.next();signup.backToRoleChoice();signup.chooseRole('owner');expect(signup.step()).toBe(1);expect(signup.form.email).toBe(form.email);fixture.destroy();
  });
  it('keeps identity and business documents required before owner signup',()=>{
    const fixture=TestBed.createComponent(SignupComponent),signup=fixture.componentInstance;signup.chooseRole('owner');signup.form={...form,role:'owner'};signup.next();signup.submit();
    expect(signup.errorMessage).toContain('government-issued ID');expect(signup.loading).toBe(false);expect(TestBed.inject(HttpTestingController).match(()=>true)).toHaveLength(0);fixture.destroy();
  });
});
