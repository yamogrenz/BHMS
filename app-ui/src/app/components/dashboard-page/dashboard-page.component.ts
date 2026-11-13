import {DashboardStylesComponent} from '../dashboard-styles/dashboard-styles.component';
import { ServerNotificationsService } from '../../services/server-notifications.service';
import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DashboardComponent } from '../dashboard/dashboard.component';
import { AuthSessionService } from '../../services/auth-session.service';

@Component({
  selector: 'app-dashboard-page',
  imports: [DashboardComponent,DashboardStylesComponent],
  template: `<app-dashboard-styles /><app-dashboard [user]="session.user()!" [token]="session.token()" (logoutRequested)="logout()" (browseRequested)="browse()" />`,
})
export class DashboardPageComponent {
  private readonly notifications=inject(ServerNotificationsService);
  readonly session = inject(AuthSessionService);
  private readonly router = inject(Router);

  async logout(): Promise<void> {
    try { await this.session.logout(); await this.router.navigateByUrl('/'); }
    catch { window.alert('Could not sign out on the server. Please try again.'); }
  }

  browse(): void {
    this.router.navigateByUrl('/browse');
  }
}
