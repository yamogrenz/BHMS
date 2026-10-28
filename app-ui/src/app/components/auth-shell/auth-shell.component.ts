import { BrandLogoComponent } from '../brand-logo/brand-logo.component';
import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-auth-shell',
  imports: [RouterLink, RouterOutlet, BrandLogoComponent],
  templateUrl: './auth-shell.component.html',
  styleUrls: ['./auth-shell.component.css', './signup-shell.css'],
})
export class AuthShellComponent {
  private readonly route = inject(ActivatedRoute);

  get signInLayout(): boolean {
    return this.route.firstChild?.snapshot.routeConfig?.path === 'login';
  }

  get signUpLayout(): boolean {
    return this.route.firstChild?.snapshot.routeConfig?.path === 'signup';
  }

  get invitationLayout(): boolean {
    return this.route.firstChild?.snapshot.data['compactInvitation'] === true;
  }
}
