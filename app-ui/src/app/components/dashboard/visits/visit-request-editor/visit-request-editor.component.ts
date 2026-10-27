import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ChangeDetectorRef, Component, DestroyRef, ElementRef, HostListener, Injector, afterNextRender, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { VisitRequest } from '../visit-request';
import type { EditorDecision } from '../../shared/editor-confirmation/editor-decision';
import { EditorConfirmationComponent } from '../../shared/editor-confirmation/editor-confirmation.component';

@Component({
  selector: 'app-visit-request-editor', imports: [FormsModule, EditorConfirmationComponent],
  templateUrl: './visit-request-editor.component.html', styleUrl: './visit-request-editor.component.css',
})
export class VisitRequestEditorComponent {
  readonly visit = input.required<VisitRequest>();
  readonly token = input.required<string>();
  readonly saved = output<VisitRequest>();
  readonly cancelled = output<void>();
  readonly refreshRequested = output<void>();
  readonly ready = signal(false);
  readonly saving = signal(false);
  readonly conflict = signal(false);
  readonly error = signal('');
  readonly decision = signal<EditorDecision<'visit request'> | null>(null);
  private pending: {date:string; time:string; message:string} | null = null;
  original!: VisitRequest;
  date = ''; time = ''; message = '';
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);
  constructor() {
    afterNextRender(() => {
      this.original = {...this.visit()}; this.date = this.original.preferred_visit_date?.slice(0, 10) || '';
      this.time = this.original.preferred_visit_time?.slice(0, 5) || ''; this.message = this.original.message || '';
      this.ready.set(true); this.changeDetector.detectChanges(); this.host.nativeElement.querySelector<HTMLInputElement>('[name="visitDate"]')?.focus();
    });
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!this.decision() || !document.querySelector('.editor-confirmation[open]')) {
        event.stopImmediatePropagation(); event.preventDefault(); this.decision() ? this.keepEditing() : this.cancel();
      }
    };
    document.addEventListener('keydown', escape, true);
    this.destroy.onDestroy(() => document.removeEventListener('keydown', escape, true));
  }
  draftChanges(): string[] {
    if (!this.ready()) return [];
    return [
      ['Preferred date', this.date, this.original.preferred_visit_date?.slice(0,10) || ''],
      ['Preferred time', this.time, this.original.preferred_visit_time?.slice(0,5) || ''],
      ['Message', this.message, this.original.message || ''],
    ].filter(([,value,original]) => value !== original).map(([label]) => label);
  }
  hasChanges(): boolean { return this.draftChanges().length > 0; }
  cancel(): void { if (!this.saving()) { if (this.hasChanges()) this.decision.set({editor:'visit request',action:'discard'}); else this.cancelled.emit(); } }
  keepEditing(): void {
    if (this.saving()) return;
    this.decision.set(null); this.pending = null;
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('[name="visitDate"]')?.focus(), {injector:this.injector});
  }
  confirmDecision(): void { if (this.saving()) return; if (this.decision()?.action === 'discard') this.cancelled.emit(); else this.save(); }
  @HostListener('window:beforeunload', ['$event'])
  protectDraft(event: BeforeUnloadEvent): void { if (this.hasChanges() || this.saving()) { event.preventDefault(); event.returnValue = ''; } }
  review(): void {
    if (!this.ready() || !this.hasChanges() || this.saving() || this.conflict() || this.visit().status !== 'pending') return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.date) || !Number.isFinite(Date.parse(this.date)) || new Date(this.date).toISOString().slice(0,10) !== this.date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(this.time) || this.message.length > 1000) {
      this.error.set('Choose a valid date and time and keep your message within 1,000 characters.'); return;
    }
    this.error.set(''); this.pending = {date:this.date,time:this.time,message:this.message}; this.decision.set({editor:'visit request',action:'save'});
  }
  save(): void {
    if (this.decision()?.action !== 'save' || !this.pending || !this.hasChanges() || this.saving() || this.conflict() || this.visit().status !== 'pending') return;
    const token = this.token(), original = this.original;
    if (!token || original.id !== this.visit().id) return;
    const draft = this.pending;
    this.error.set(''); this.saving.set(true);
    this.http.patch<VisitRequest>(`http://localhost:5000/api/visits/mine/${original.id}`, {
      preferredVisitDate: draft.date, preferredVisitTime: draft.time, message: draft.message,
      expected: { preferredVisitDate: original.preferred_visit_date?.slice(0,10) || null, preferredVisitTime: original.preferred_visit_time || null, message: original.message ?? null },
    }, { headers: new HttpHeaders({Authorization: `Bearer ${token}`}) }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: updated => {
        if (token !== this.token()) return;
        this.saving.set(false); this.saved.emit({...original, ...updated, id: Number(updated.id)});
      },
      error: error => {
        if (token !== this.token()) return;
        this.saving.set(false); this.keepEditing(); this.error.set(error.error?.message || 'Could not save the request. Your changes are still here; please try again.');
        if (error.status === 409) { this.conflict.set(true); this.refreshRequested.emit(); }
      },
    });
  }
}
