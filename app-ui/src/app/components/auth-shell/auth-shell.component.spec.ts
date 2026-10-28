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

  it('keeps the KALIrent brand across auth pages and limits the compact shell to claims', async () => {
    const harness = await RouterTestingHarness.create('/auth/claim');
    expect(harness.routeNativeElement?.querySelector('.invitation-shell')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('.auth-panel-brand [aria-label="KALIrent"]')).not.toBeNull();
    await harness.navigateByUrl('/auth/login');
    expect(harness.routeNativeElement?.querySelector('.invitation-shell')).toBeNull();
    expect(harness.routeNativeElement?.querySelector('.sign-in-shell')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('.compact-auth-shell')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('.auth-panel-brand [aria-label="KALIrent"]')).not.toBeNull();
    await harness.navigateByUrl('/auth/signup');
    expect(harness.routeNativeElement?.querySelector('.sign-up-shell')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('.compact-auth-shell')).not.toBeNull();
    expect(harness.routeNativeElement?.querySelector('.sign-in-shell')).toBeNull();
    expect(harness.routeNativeElement?.querySelector('.invitation-shell')).toBeNull();
  });
});
