import { Component, inject } from '@angular/core';
import { TenantBrowseComponent } from '../tenant-browse/tenant-browse.component';
import { AuthSessionService } from '../../services/auth-session.service';

@Component({
  selector: 'app-tenant-browse-page',
  imports: [TenantBrowseComponent],
  template: `<app-tenant-browse [token]="session.token()" />`,
})
export class TenantBrowsePageComponent {
  readonly session = inject(AuthSessionService);
}
