import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-auth-shell',
  imports: [RouterLink, RouterOutlet],
  templateUrl: './auth-shell.component.html',
  styleUrl: './auth-shell.component.css',
})
export class AuthShellComponent {
  private readonly route = inject(ActivatedRoute);

  get invitationLayout(): boolean {
    return this.route.firstChild?.snapshot.data['compactInvitation'] === true;
  }
}
