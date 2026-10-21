import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DashboardComponent } from '../dashboard/dashboard.component';
import { AuthSessionService } from '../../services/auth-session.service';

@Component({
  selector: 'app-dashboard-page',
  imports: [DashboardComponent],
  template: `<app-dashboard [user]="session.user()!" [token]="session.token()" (logoutRequested)="logout()" (browseRequested)="browse()" />`,
})
export class DashboardPageComponent {
  readonly session = inject(AuthSessionService);
  private readonly router = inject(Router);

  logout(): void {
    this.session.clearSession();
    this.router.navigateByUrl('/');
  }

  browse(): void {
    this.router.navigateByUrl('/browse');
  }
}
