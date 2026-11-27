import { inject } from '@angular/core';
import type { OwnerOnboardingComponent } from './auth/owner-onboarding/owner-onboarding.component';
import { CanActivateFn, RedirectCommand, Router, Routes } from '@angular/router';
import { AuthSessionService } from './services/auth-session.service';

const signedInGuard: CanActivateFn = () => {
  const session = inject(AuthSessionService);
  const router = inject(Router);
  return session.isAuthenticated()
    ? session.ownerOnboarding()
      ? router.createUrlTree(['/owner-onboarding'])
      : true
    : router.createUrlTree(['/auth/login']);
};

const tenantGuard: CanActivateFn = () => {
  const session = inject(AuthSessionService);
  const router = inject(Router);
  if (!session.isAuthenticated()) return router.createUrlTree(['/auth/login']);
  return session.user()?.role === 'tenant' ? true : router.createUrlTree(['/dashboard']);
};

export const routes: Routes = [
  { path: 'manager-invitation', loadComponent: () => import('./auth/manager-invitation/manager-invitation.component').then(m => m.ManagerInvitationComponent), title: 'Manager invitation | KALIrent' },
  { path: 'property-team', loadComponent: () => import('./components/property-team/property-team.component').then(m => m.PropertyTeamComponent), title: 'Property team | KALIrent' },
  {path:'privacy',loadComponent:()=>import('./components/legal/legal-document.component').then(m=>m.LegalDocumentComponent),data:{document:'privacy'},title:'Privacy Notice | KALIrent'},
  {path:'terms',loadComponent:()=>import('./components/legal/legal-document.component').then(m=>m.LegalDocumentComponent),data:{document:'terms'},title:'Terms of Use | KALIrent'},
  {
    path: 'owner-onboarding',
    loadComponent: () =>
      import('./auth/owner-onboarding/owner-onboarding.component').then(
        (m) => m.OwnerOnboardingComponent,
      ),
    canActivate: [
      () => {
        const session = inject(AuthSessionService),
          router = inject(Router);
        return !session.isAuthenticated()
          ? router.createUrlTree(['/auth/login'])
          : session.user()?.role === 'owner'
            ? true
            : router.createUrlTree(['/dashboard']);
      },
    ],
    canDeactivate: [(component: OwnerOnboardingComponent) => component.canLeave()],
    title: 'Owner application | KALIrent',
  },
  {
    path: '',
    loadComponent: () => import('./components/home/home.component').then((m) => m.HomeComponent),
    canActivate: [
      (route) => {
        if (route.fragment !== 'list-your-property') return true;
        const router = inject(Router);
        return new RedirectCommand(router.createUrlTree(['/'], { queryParams: route.queryParams }), { replaceUrl: true });
      },
    ],
    title: 'KALIrent | Kalibo Boarding Houses',
  },
  {
    path: 'auth',
    loadComponent: () =>
      import('./components/auth-shell/auth-shell.component').then((m) => m.AuthShellComponent),
    children: [
      {
        path: 'login',
        loadComponent: () => import('./auth/login/login.component').then((m) => m.LoginComponent),
        title: 'Sign in | KALIrent',
      },
      {
        path: 'forgot-password',
        loadComponent: () =>
          import('./auth/password-recovery/password-recovery.component').then(
            (m) => m.PasswordRecoveryComponent,
          ),
        title: 'Reset password | KALIrent',
      },
      {
        path: 'reset-password',
        loadComponent: () =>
          import('./auth/password-recovery/password-recovery.component').then(
            (m) => m.PasswordRecoveryComponent,
          ),
        title: 'New password | KALIrent',
      },
      {
        path: 'signup',
        loadComponent: () =>
          import('./auth/signup/signup.component').then((m) => m.SignupComponent),
        title: 'Create account | KALIrent',
      },
      {
        path: 'claim',
        loadComponent: () =>
          import('./auth/tenant-invitation/tenant-invitation.component').then(
            (m) => m.TenantInvitationComponent,
          ),
        data: { compactInvitation: true },
        title: 'Claim your tenant account | KALIrent',
      },
      { path: '', pathMatch: 'full', redirectTo: 'login' },
    ],
  },
  {
    path: 'dashboard',
    loadComponent: () =>
      import('./components/dashboard-page/dashboard-page.component').then(
        (m) => m.DashboardPageComponent,
      ),
    canActivate: [signedInGuard],
    title: 'Dashboard | KALIrent',
  },
  {
    path: 'browse',
    loadComponent: () =>
      import('./components/tenant-browse-page/tenant-browse-page.component').then(
        (m) => m.TenantBrowsePageComponent,
      ),
    canActivate: [tenantGuard],
    title: 'Browse rooms | KALIrent',
  },
  { path: 'login', pathMatch: 'full', redirectTo: 'auth/login' },
  { path: 'signup', pathMatch: 'full', redirectTo: 'auth/signup' },
  { path: '**', redirectTo: '' },
];
