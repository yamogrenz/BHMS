import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import type { LeaseRecord } from './lease-records';
import { firstRentDue, type RentDueTiming } from './rent-schedule';

const scheduleNames: Record<RentDueTiming, string> = {
  lease_start: 'On lease start day',
  after_first_month: 'One month after lease start',
  custom: 'Custom first due date',
  month_start: 'Start of each month',
  month_end: 'End of each month',
};

@Component({
  selector: 'app-lease-rent-terms',
  imports: [DatePipe],
  template: `
    <dl aria-label="Rent payment schedule">
      <div class="schedule"><dt>Payment schedule</dt><dd>{{ schedule() }}</dd></div>
      <div><dt>First rent due</dt><dd>{{ first() ? (first() | date:'mediumDate') : 'Not recorded' }}</dd></div>
      <div><dt>Recurring due date</dt><dd>{{ recurring() }}</dd></div>
      @if (day() > 28 && lease().rent_due_timing !== 'month_end') {
        <div class="note"><dt>Shorter months</dt><dd>Use the last day when the due date falls beyond month-end.</dd></div>
      }
    </dl>
  `,
  styles: [`
    :host { display:block; container-type:inline-size; margin:0 0 12px; }
    dl { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px 12px; margin:0; padding:12px; background:#edf8f4; border:1px solid #d4e8df; border-radius:10px; }
    dt { color:#486961; font-size:12px; }
    dd { margin:3px 0 0; color:#164c44; font-size:14px; font-weight:650; line-height:1.35; overflow-wrap:anywhere; }
    .schedule,.note { grid-column:1/-1; }
    .note { border-top:1px solid #d4e8df; padding-top:7px; }
    .note dt,.note dd { display:inline; font-size:12px; }
    .note dt { font-weight:650; margin-right:5px; }
    .note dd { font-weight:400; }
    @container (min-width:500px) {
      dl { grid-template-columns:1.35fr 1fr 1.15fr; }
      .schedule { grid-column:auto; }
    }
    @container (max-width:265px) { dl { grid-template-columns:1fr; } }
  `],
})
export class LeaseRentTermsComponent {
  readonly lease = input.required<LeaseRecord>();
  readonly schedule = computed(() => scheduleNames[this.lease().rent_due_timing ?? 'lease_start']);
  readonly first = computed(() => this.lease().first_rent_due_date || firstRentDue(this.lease()));
  readonly day = computed(() => {
    const lease = this.lease();
    if (lease.rent_due_timing === 'month_start') return 1;
    const anchor = lease.rent_due_timing === 'custom' ? lease.rent_due_date : lease.start_date;
    return lease.due_day || Number(anchor?.slice(8, 10));
  });
  readonly recurring = computed(() => {
    if (this.lease().rent_due_timing === 'month_end') return 'Last day of each month';
    const day = this.day();
    if (!day) return 'Not recorded';
    const suffix = day >= 11 && day <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][day % 10] || 'th';
    return day + suffix + ' of each month';
  });
}
