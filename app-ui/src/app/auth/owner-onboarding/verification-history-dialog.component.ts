import { Component, DestroyRef, ElementRef, afterNextRender, inject, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { OwnerApplication, OwnerOnboardingService } from './owner-onboarding.service';
import { VerificationRecordComponent } from './verification-record.component';

@Component({
  selector: 'app-verification-history-dialog',
  imports: [VerificationRecordComponent],
  template: `
    <dialog #dialog aria-labelledby="history-dialog-title" (keydown.escape)="$event.stopPropagation()"
      (cancel)="$event.preventDefault(); dismiss()">
      <header>
        <h2 id="history-dialog-title">Verification history</h2>
        <button type="button" autofocus aria-label="Close verification history" (click)="dismiss()">×</button>
      </header>
      <div class="history-body">
        @if (application(); as record) {
          <app-verification-record [application]="record" />
        } @else if (failed()) {
          <p role="alert">Couldn’t load verification history.</p>
          <button type="button" (click)="load()">Try again</button>
        } @else {
          <p role="status">Loading verification history…</p>
        }
      </div>
    </dialog>
  `,
  styleUrl: './verification-history-dialog.component.css',
})
export class VerificationHistoryDialogComponent {
  readonly dismissed = output<void>();
  readonly application = signal<OwnerApplication | null>(null);
  readonly failed = signal(false);
  private readonly service = inject(OwnerOnboardingService);
  private readonly destroy = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => this.dialog().nativeElement.showModal());
    this.load();
  }

  load(): void {
    this.failed.set(false);
    this.service.load().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: record => this.application.set(record),
      error: () => this.failed.set(true),
    });
  }

  dismiss(): void {
    this.dialog().nativeElement.close();
    this.dismissed.emit();
  }
}
