import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { LoginComponent } from './login.component';
import { AuthSessionService } from '../../services/auth-session.service';

describe('Sign-in feedback',()=>{
  it('renders failed sign-in feedback and enables retry without another user event',async()=>{
    TestBed.configureTestingModule({imports:[LoginComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigateByUrl:vi.fn()}},{provide:AuthSessionService,useValue:{startSession:vi.fn()}}]});
    const fixture=TestBed.createComponent(LoginComponent),http=TestBed.inject(HttpTestingController);
    fixture.componentInstance.form={email:'tenant@example.test',password:'sample-password'};await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement;root.querySelector<HTMLButtonElement>('.primary')!.click();await fixture.whenStable();
    expect(root.querySelector('.primary')?.textContent).toContain('Signing in');
    http.expectOne('http://localhost:5000/api/auth/login').flush({message:'Email or password is incorrect. Please try again.'},{status:401,statusText:'Unauthorized'});
    await fixture.whenStable();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('incorrect');
    expect(root.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(false);
    expect(root.querySelector('.primary')?.textContent?.trim()).toBe('Sign in');
    fixture.destroy();http.verify();
  });
});
