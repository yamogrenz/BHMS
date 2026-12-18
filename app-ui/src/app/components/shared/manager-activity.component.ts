import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, input } from '@angular/core';

export interface ManagerActivity {
  id: number | string;
  action: string;
  actor_name: string;
  created_at: string;
}

@Component({
  selector: 'app-manager-activity',
  imports: [DatePipe, NgTemplateOutlet],
  template: `
    @if (entries(); as actions) {
      @if (actions.length) {
        <section aria-label="Manager activity">
          <ng-container *ngTemplateOutlet="entry; context: { $implicit: actions[0] }" />
          @if (actions.length > 1) {
            <details>
              <summary>Earlier manager actions ({{ actions.length - 1 }})</summary>
              @for (action of actions.slice(1); track action.id) {
                <ng-container *ngTemplateOutlet="entry; context: { $implicit: action }" />
              }
            </details>
          }
        </section>
      }
    }
    <ng-template #entry let-action>
      <div class="entry">
        <span><strong>{{ action.actor_name }}</strong> · Manager</span>
        <span>{{ labels[action.action] || action.action }}</span>
        <time [attr.datetime]="action.created_at">{{ action.created_at | date:'MMM d, y, h:mm a':'+0800' }} PHT</time>
      </div>
    </ng-template>
  `,
  styles: `
    :host { display: block; min-width: 0; grid-column: 1 / -1; }
    :host:empty { display: none; }
    section { margin: .45rem 0; padding: .55rem .75rem; border-left: 3px solid #148476;
      background: #eef8f5; border-radius: .45rem; color: #204843; font-size: .84rem; line-height: 1.45; }
    .entry { display: flex; align-items: baseline; gap: .15rem .8rem; flex-wrap: wrap; overflow-wrap: anywhere; }
    time { color: #45645f; font-size: .78rem; }
    summary { color: #11665c; font-weight: 600; cursor: pointer; padding-top: .3rem; }
    details .entry { border-top: 1px solid #cee4de; padding-top: .4rem; margin-top: .4rem; }
  `,
})
export class ManagerActivityComponent {
  readonly entries = input<ManagerActivity[] | null>();
  readonly labels: Record<string, string> = {
    booking_accepted: 'Accepted the booking', booking_declined: 'Declined the booking',
    visit_approved: 'Approved the visit', visit_declined: 'Declined the visit',
    visit_time_proposed: 'Proposed a new visit time', lease_created: 'Created the lease',
    lease_updated: 'Updated lease terms', lease_ended: 'Ended the lease', lease_reactivated: 'Reactivated the lease',
    room_created: 'Added the room', room_updated: 'Updated the room', room_photo_added: 'Added a room photo',
    room_photo_removed: 'Removed a room photo', review_reported: 'Reported the review',
  };
}
