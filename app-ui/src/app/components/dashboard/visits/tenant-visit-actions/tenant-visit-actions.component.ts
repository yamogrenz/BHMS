import {visitIsArchived,visitCanArchive} from '../visit-archive';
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
  readonly visitIsArchived=visitIsArchived;
  readonly visitCanArchive=visitCanArchive;
  readonly archiveRequested=output<boolean>();
  readonly cancelRequested = output<void>();
  readonly deleteRequested = output<void>();
}
