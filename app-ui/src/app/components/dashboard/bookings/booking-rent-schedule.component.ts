import { DatePipe } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstRentDue, rentDueLabel, RentDueTiming, validRentSchedule } from '../leases/rent-schedule';

interface Stay {
  id?: number;
  stay_type?: string;
  move_in_date?: string;
  move_out_date?: string | null;
  status?: string;
  rent_due_timing?: RentDueTiming;
  rent_due_date?: string | null;
}

export class BookingRentSchedule {
  readonly timing = signal<RentDueTiming>('lease_start');
  readonly customDate = signal('');
  private readonly stays = signal<Stay[]>([]);
  readonly enabled = computed(() => this.stays().length > 0);
  readonly earliest = computed(() => this.stays().map(stay => stay.move_in_date || '').sort().at(-1) || '');
  readonly end = computed(() => this.stays().map(stay => stay.move_out_date).filter(Boolean).sort()[0] || '');
  readonly lastDay = computed(() => {
    if (!this.end()) return '';
    const date = new Date(this.end());
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
  });
  readonly preview = computed(() => this.stays().map(stay => ({
    start_date: stay.move_in_date || '',
    end_date: stay.move_out_date,
    rent_due_timing: this.timing(),
    rent_due_date: this.timing() === 'custom' ? this.customDate() : null,
  })));
  readonly first = computed(() => this.preview().map(firstRentDue).sort());
  readonly error = computed(() => {
    if (!this.enabled()) return '';
    if (this.timing() === 'custom' && !this.customDate()) return 'Choose the first rent date.';
    if (this.preview().some(stay => !validRentSchedule(stay) ||
        (stay.end_date && firstRentDue(stay) >= stay.end_date))) {
      return 'First rent must fall on or after move-in and before move-out for each booking.';
    }
    return '';
  });

  reset(records: Stay[]) {
    this.timing.set('lease_start');
    this.customDate.set('');
    this.stays.set(records.filter(record => record.stay_type !== 'transient'));
  }

  payload() {
    if (!this.enabled() || this.timing() === 'lease_start') return {};
    return { rentDueTiming: this.timing(), rentDueDate: this.timing() === 'custom' ? this.customDate() : null };
  }
}

@Component({
  selector: 'app-booking-rent-schedule',
  imports: [FormsModule, DatePipe],
  template: `
    @let draft = schedule();
    @if (draft.enabled()) {
      <fieldset [disabled]="busy()">
        <legend>Rent due schedule</legend>
        <select name="rentDueTiming" aria-label="Rent due schedule" [ngModel]="draft.timing()" (ngModelChange)="draft.timing.set($event)">
          <option value="lease_start">On move-in day</option>
          <option value="after_first_month">One month after move-in</option>
          <option value="custom">Choose a first due date</option>
        </select>
        @if (draft.timing() === 'custom') {
          <label>First rent due
            <input type="date" name="rentDueDate" [min]="draft.earliest()" [max]="draft.lastDay()"
              [ngModel]="draft.customDate()" (ngModelChange)="draft.customDate.set($event)" required />
          </label>
        }
        <div aria-live="polite">
          @if (draft.error()) {
            <p [class.invalid]="draft.customDate() || draft.timing() !== 'custom'">{{ draft.error() }}</p>
          } @else if (draft.first()[0]) {
            <p>First rent due <strong>{{ draft.first()[0] | date:'mediumDate' }}</strong>
              @if (draft.first().at(-1) !== draft.first()[0]) {
                to <strong>{{ draft.first().at(-1) | date:'mediumDate' }}</strong> across the selection
              }
            </p>
            <small>Rent repeats monthly on the same day, or the last day of shorter months.</small>
          }
        </div>
      </fieldset>
    }
  `,
  styles: [`
    :host { display:block; min-width:0; }
    fieldset { display:grid; gap:8px; margin:14px 0 0; padding:10px 12px 12px; min-width:0; background:#f2f9f7; border:1px solid #cbded9; border-radius:10px; color:#214c47; }
    legend,label { font-size:13px; font-weight:700; }
    legend { padding:0 5px; }
    label { display:grid; min-width:0; gap:5px; }
    input,select { box-sizing:border-box; width:100%; min-width:0; max-width:100%; min-height:42px; padding:8px; background:white; color:#193f40; border:1px solid #b7d5ce; border-radius:7px; font:inherit; font-size:14px; }
    input:focus-visible,select:focus-visible { outline:2px solid #158077; outline-offset:1px; }
    p { margin:0; font-size:13px; line-height:1.5; }
    strong { color:#086b61; }
    small { display:block; color:#526d6a; font-size:12px; line-height:1.45; margin-top:3px; }
    .invalid { color:#a22b40; }
  `],
})
export class BookingRentScheduleComponent {
  readonly schedule = input.required<BookingRentSchedule>();
  readonly busy = input(false);
}

@Component({
  selector: 'app-booking-rent-summary',
  imports: [DatePipe],
  template: `
    @if (first(); as date) {
      <div><span>First rent due <strong>{{ date | date:'mediumDate' }}</strong></span>
        <span>{{ recurring() }}</span></div>
    }
  `,
  styles: [`
    div { display:flex; flex-wrap:wrap; gap:5px 12px; align-items:baseline; justify-content:space-between; margin:10px 0; padding:11px 12px; background:#e6f5ef; color:#215c54; border-radius:9px; font-size:13px; }
    strong { display:inline-block; margin-left:4px; font-size:15px; }
  `],
})
export class BookingRentSummaryComponent {
  readonly record = input.required<Stay>();
  private readonly lease = computed(() => ({
    start_date: this.record().move_in_date || '',
    rent_due_timing: this.record().rent_due_timing,
    rent_due_date: this.record().rent_due_date,
  }));
  readonly first = computed(() => {
    const record = this.record();
    if (!record.rent_due_timing || record.stay_type === 'transient' ||
        !['awaiting_payment','payment_review','confirmed','checked_in','completed'].includes(record.status || '')) return '';
    return firstRentDue(this.lease());
  });
  readonly recurring = computed(() => rentDueLabel(this.lease()));
}
