import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import type { PaymentRecord } from './room-payments.component';

@Component({
  selector: 'app-payment-review-confirmation',
  imports: [CommonModule, FormsModule],
  templateUrl: './payment-review-confirmation.component.html',
  styleUrls: ['../dashboard/shared/editor-confirmation/editor-confirmation.component.css', './payment-review-confirmation.component.css'],
})
export class PaymentReviewConfirmationComponent {
  readonly payment = input.required<PaymentRecord>();
  readonly action = input.required<'paid' | 'failed'>();
  readonly busy = input(false);
  readonly error = input('');
  readonly receiptConfirmed = input(false);
  readonly note = input('');
  readonly receiptConfirmedChange = output<boolean>();
  readonly noteChange = output<string>();
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    afterNextRender(() => {
      this.dialog()?.nativeElement.showModal();
      this.dialog()?.nativeElement.querySelector<HTMLButtonElement>('.payment-confirm-cancel')?.focus();
    });
    document.addEventListener('keydown', this.onKey, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', this.onKey, true);
      this.dialog()?.nativeElement.close?.();
    });
  }
  canConfirm(): boolean { return !this.busy() && (this.action() === 'paid' ? this.receiptConfirmed() : !!this.note().trim()); }
  confirm(): void { if (this.canConfirm()) this.confirmed.emit(); }
  cancel(): void { if (!this.busy()) this.cancelled.emit(); }
  roomLabel(): string {
    const room = this.payment().room_number?.trim();
    return room ? /^room\b/i.test(room) ? room.replace(/^room\b/i, 'Room') : 'Room ' + room : 'Room';
  }
  backdrop(event: MouseEvent): void {
    const dialog = this.dialog()?.nativeElement;
    if (event.target !== dialog || !dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.cancel();
  }
  private readonly onKey = (event: KeyboardEvent): void => {
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.cancel(); }
    if (event.key !== 'Tab') return;
    const controls = [...(this.dialog()?.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled)') || [])];
    const first = controls[0], last = controls.at(-1);
    if (!first) { event.preventDefault(); return; }
    if (!controls.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
}
