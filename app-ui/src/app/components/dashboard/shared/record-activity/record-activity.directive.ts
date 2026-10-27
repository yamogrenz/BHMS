import { Directive, computed, inject, input } from '@angular/core';
import { ActivityKind, RecordActivityService } from '../../../../services/record-activity.service';

@Directive({
  selector: '[recordActivity]',
  host: {
    '[class.record-unread]': 'unread()',
    '[attr.data-new-record]': 'unread() ? "true" : null',
    '[attr.aria-description]': 'unread() ? "Newly received record. Open to mark as read." : null',
  },
})
export class RecordActivityDirective {
  readonly recordActivity = input.required<ActivityKind>();
  readonly recordId = input.required<number>();
  readonly recordActivityEnabled = input(true);
  private readonly activity = inject(RecordActivityService);
  readonly unread = computed(() => this.recordActivityEnabled() && this.activity.isNew(this.recordActivity(), Number(this.recordId())));
}
