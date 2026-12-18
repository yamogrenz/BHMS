import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { UpfrontCostsComponent } from '../../../shared/upfront-costs/upfront-costs.component';
import { depositMonthsFor, depositDescription } from '../../../shared/upfront-costs/deposit-rule';
import { DatePipe } from '@angular/common';
import { firstRentDue, rentScheduleLabel, validRentSchedule, RentDueTiming } from '../rent-schedule';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, HostListener, Injector, afterNextRender, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { LeaseRecord } from '../lease-records';
import { EditorConfirmationComponent } from '../../shared/editor-confirmation/editor-confirmation.component';

interface LeaseEditDraft { rentDueTiming: RentDueTiming; rentDueDate: string; monthlyRate: number | null; depositMonths: number | null; endDate: string; notes: string; }
@Component({
  selector: 'app-lease-editor',
  imports: [LoadingSkeletonComponent, UpfrontCostsComponent, FormsModule, DatePipe, EditorConfirmationComponent],
  templateUrl: './lease-editor.component.html',
  styleUrl: './lease-editor.component.css',
})
export class LeaseEditorComponent {
  readonly lease = input.required<LeaseRecord>();
  readonly token = input.required<string>();
  readonly propertyId = input<number>();
  readonly today = input.required<string>();
  readonly busyChange = output<boolean>();
  readonly saved = output<LeaseRecord>();
  readonly cancelled = output<void>();
  readonly ready = signal(false);
  readonly confirming = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly discarding = signal(false);
  original!: LeaseRecord;
  legacyDeposit():boolean {return !!this.original && depositMonthsFor(this.original) === null;}
  form: LeaseEditDraft = { rentDueTiming: 'lease_start', rentDueDate: '', monthlyRate: null, depositMonths: null, endDate: '', notes: '' };
  pending: LeaseEditDraft | null = null;
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!this.discarding()) this.onKey(event);
      else if (!document.querySelector('.editor-confirmation[open]')) { event.preventDefault(); event.stopImmediatePropagation(); this.keepEditing(); }
    };
    document.addEventListener('keydown', escape, true);
    this.destroyRef.onDestroy(() => document.removeEventListener('keydown', escape, true));
    afterNextRender(() => {
      this.original = { ...this.lease() };
      this.form = { rentDueTiming: this.original.rent_due_timing || 'lease_start', rentDueDate: this.original.rent_due_date || '', monthlyRate: Number(this.original.monthly_rate), depositMonths: depositMonthsFor(this.original),
        endDate: this.original.end_date || '', notes: this.original.notes || '' };
      this.ready.set(true); this.focus('[name="leaseMonthlyRate"]');
    });
  }
  firstDueDate(): string { return firstRentDue({ ...this.original, rent_due_timing: this.form.rentDueTiming, rent_due_date: this.form.rentDueDate }); }
  draftChanges(): string[] {
    if (!this.ready()) return [];
    return [
      ['Rent due schedule', this.form.rentDueTiming, this.original.rent_due_timing || 'lease_start'],
      ['First due date', this.form.rentDueTiming === 'custom' ? this.form.rentDueDate : '', this.original.rent_due_timing === 'custom' ? this.original.rent_due_date || '' : ''],
      ['Monthly rent', this.form.monthlyRate, Number(this.original.monthly_rate)],
      ['Required deposit (months)', this.form.depositMonths, depositMonthsFor(this.original)],
      ['End date', this.form.endDate, this.original.end_date || ''],
      ['Notes', this.form.notes.trim(), (this.original.notes || '').trim()],
    ].filter(([,value,original]) => value !== original).map(([label]) => String(label));
  }
  hasChanges(): boolean { return this.draftChanges().length > 0; }
  cancel(): void { if (!this.saving()) { if (this.hasChanges()) this.discarding.set(true); else this.cancelled.emit(); } }
  keepEditing(): void { this.discarding.set(false); this.focus(this.confirming() ? '.lease-edit-back' : '[name="leaseMonthlyRate"]'); }
  discard(): void { if (!this.saving()) { this.discarding.set(false); this.cancelled.emit(); } }
  @HostListener('window:beforeunload', ['$event'])
  protectDraft(event: BeforeUnloadEvent): void { if (this.hasChanges() || this.saving()) { event.preventDefault(); event.returnValue = ''; } }
  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }
  review(): void {
    if (!this.ready() || this.saving()) return;
    this.error.set('');
    const money = (value: unknown) => /^\d{1,10}(\.\d{1,2})?$/.test(String(value));
    if (!this.original.edit_version) { this.error.set('Close the editor and refresh the dashboard before editing this lease.'); return; }
    if (!validRentSchedule({ ...this.original, end_date: this.form.endDate === (this.original.end_date || '') ? null : this.form.endDate, rent_due_timing: this.form.rentDueTiming, rent_due_date: this.form.rentDueDate }) || !money(this.form.monthlyRate) || !(this.form.depositMonths === null && depositMonthsFor(this.original) === null || [0,1,2].includes(this.form.depositMonths as number)) || this.form.notes.length > 3000) {
      this.error.set('Check the rent, deposit and notes.'); return;
    }
    const end = this.form.endDate;
    if ((this.original.status === 'ended' && end !== (this.original.end_date || '')) || (this.original.status === 'active' && end &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(end) || !Number.isFinite(Date.parse(end)) || new Date(end).toISOString().slice(0, 10) !== end || end <= this.today() || end <= this.original.start_date))) {
      this.error.set('For active leases choose a future end date after the start date, or leave it blank. Ended leases keep their actual end date.'); return;
    }
    this.pending = { ...this.form, notes: this.form.notes.trim(), rentDueDate: this.form.rentDueTiming === 'custom' ? this.form.rentDueDate : '' };
    if (!this.changes().length) { this.error.set('No changes to save.'); this.pending = null; return; }
    this.confirming.set(true); this.focus('.lease-edit-back');
  }
  changes(): { label: string; before: string; after: string }[] {
    if (!this.pending || !this.original) return [];
    const money = (value: number) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value);
    return [
      { label: 'Rent due schedule', before: rentScheduleLabel(this.original), after: rentScheduleLabel({ ...this.original, rent_due_timing: this.pending.rentDueTiming, rent_due_date: this.pending.rentDueDate }) },
      { label: 'Monthly rent', before: money(Number(this.original.monthly_rate)), after: money(Number(this.pending.monthlyRate)) },
      { label: 'Required deposit', before: depositDescription(this.original), after: depositDescription({...this.original,monthly_rate:this.pending.monthlyRate,deposit_months:this.pending.depositMonths}) },
      { label: 'End date', before: this.original.end_date || 'Open ended', after: this.pending.endDate || 'Open ended' },
      { label: 'Notes', before: this.original.notes || 'None', after: this.pending.notes || 'None' },
    ].filter(change => change.before !== change.after);
  }
  back(): void { if (!this.saving()) { this.confirming.set(false); this.error.set(''); this.focus('[name="leaseMonthlyRate"]'); } }
  save(): void {
    if (!this.confirming() || !this.pending || this.saving()) return;
    const token = this.token(), draft = this.pending;
    this.saving.set(true); this.error.set(''); this.busyChange.emit(true); this.focus('.lease-editor-modal');
    this.http.put<LeaseRecord>(`http://localhost:5000/api/leases/${this.original.id}${this.propertyId() ? '?propertyId=' + this.propertyId() : ''}`, {
      confirmEdit: true, expectedVersion: this.original.edit_version, monthlyRate: draft.monthlyRate, ...(draft.depositMonths === null ? {} : {depositMonths: draft.depositMonths}),
      rentDueTiming: draft.rentDueTiming, rentDueDate: draft.rentDueTiming === 'custom' ? draft.rentDueDate : null, numberOfOccupants: Number(this.original.number_of_occupants ?? 1), endDate: draft.endDate || null, notes: draft.notes,
    }, { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: lease => { if (token !== this.token()) return; this.saving.set(false); this.busyChange.emit(false); this.saved.emit(lease); },
      error: error => { if (token !== this.token()) return; this.saving.set(false); this.busyChange.emit(false);
        this.error.set(error.error?.message || 'Could not save the lease. Please try again.'); this.focus('.lease-edit-back'); },
    });
  }
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); this.confirming() ? this.back() : this.cancel(); }
    if (event.key !== 'Tab') return;
    const modal = event.currentTarget as HTMLElement;
    const controls = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')];
    const first = controls[0], last = controls.at(-1);
    if (!first || !last) { event.preventDefault(); modal.focus(); }
    else if (!modal.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
}
