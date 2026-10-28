import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { LoginComponent } from './auth/login/login.component';
import { AuthShellComponent } from './components/auth-shell/auth-shell.component';
import { DashboardPageComponent } from './components/dashboard-page/dashboard-page.component';
import { HomeComponent } from './components/home/home.component';
import { AuthSessionService } from './services/auth-session.service';

const signedInGuard: CanActivateFn = () => {
  const session = inject(AuthSessionService);
  return session.isAuthenticated() ? true : inject(Router).createUrlTree(['/auth/login']);
};

const tenantGuard: CanActivateFn = () => {
  const session = inject(AuthSessionService);
  const router = inject(Router);
  return session.isAuthenticated() && session.user()?.role === 'tenant'
    ? true
    : router.createUrlTree(['/dashboard']);
};

export const routes: Routes = [
  { path: '', component: HomeComponent, title: 'KALIrent | Kalibo Boarding Houses' },
  {
    path: 'auth',
    component: AuthShellComponent,
    children: [
      { path: 'login', component: LoginComponent, title: 'Sign in | KALIrent' },
      { path: 'signup', loadComponent: () => import('./auth/signup/signup.component').then(m => m.SignupComponent), title: 'Create account | KALIrent' },
      { path: 'claim', loadComponent: () => import('./auth/tenant-invitation/tenant-invitation.component').then(m => m.TenantInvitationComponent), data: { compactInvitation: true }, title: 'Claim your tenant account | KALIrent' },
      { path: '', pathMatch: 'full', redirectTo: 'login' },
    ],
  },
  {
    path: 'dashboard',
    component: DashboardPageComponent,
    canActivate: [signedInGuard],
    title: 'Dashboard | KALIrent',
  },
  {
    path: 'browse',
    loadComponent: () => import('./components/tenant-browse-page/tenant-browse-page.component').then(m => m.TenantBrowsePageComponent),
    canActivate: [tenantGuard],
    title: 'Browse rooms | KALIrent',
  },
  { path: 'login', pathMatch: 'full', redirectTo: 'auth/login' },
  { path: 'signup', pathMatch: 'full', redirectTo: 'auth/signup' },
  { path: '**', redirectTo: '' },
];
