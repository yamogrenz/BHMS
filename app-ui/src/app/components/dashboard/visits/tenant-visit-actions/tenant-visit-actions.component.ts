import { Component, input, output } from '@angular/core';
import type { VisitRequest } from '../visit-request';

@Component({
  selector: 'app-tenant-visit-actions',
  templateUrl: './tenant-visit-actions.component.html',
  styleUrl: './tenant-visit-actions.component.css',
})
export class TenantVisitActionsComponent {
  readonly visit = input.required<VisitRequest>();
  readonly busy = input(false);
  readonly cancelRequested = output<void>();
  readonly deleteRequested = output<void>();
}
