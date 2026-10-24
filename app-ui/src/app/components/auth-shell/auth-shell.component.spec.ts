import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthShellComponent } from './auth-shell.component';

@Component({ template: '<p>Account page</p>' })
class AccountPageStub {}

describe('Invitation-specific auth layout', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([
    { path: 'auth', component: AuthShellComponent, children: [
      { path: 'claim', component: AccountPageStub, data: { compactInvitation: true } },
      { path: 'login', component: AccountPageStub },
      { path: 'signup', component: AccountPageStub },
    ] },
  ])] }));

  it('uses the compact shell only for invitation claims and restores normal auth pages', async () => {
    const harness = await RouterTestingHarness.create('/auth/claim');
    expect(harness.routeNativeElement?.querySelector('.invitation-shell')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('.invitation-brand')).not.toBeNull();
    await harness.navigateByUrl('/auth/login');
    expect(harness.routeNativeElement?.querySelector('.invitation-shell')).toBeNull();
    expect(harness.routeNativeElement?.querySelector('.invitation-brand')).toBeNull();
    await harness.navigateByUrl('/auth/signup');
    expect(harness.routeNativeElement?.querySelector('.invitation-shell')).toBeNull();
  });
});
