import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import type { PaymentRecord } from './room-payments.component';

@Component({
  selector: 'app-payment-refund-form',
  imports: [CommonModule, FormsModule],
  templateUrl: './payment-refund-form.component.html',
  styleUrl: './payment-refund-form.component.css',
})
export class PaymentRefundFormComponent {
  readonly payment = input.required<PaymentRecord>();
  readonly reason = input('');
  readonly returned = input(false);
  readonly busy = input(false);
  readonly suspended = input(false);
  readonly error = input('');
  readonly reasonChange = output<string>();
  readonly returnedChange = output<boolean>();
  readonly cancelled = output<void>();
  readonly continued = output<void>();
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  constructor() {
    afterNextRender(() => { this.dialog()?.nativeElement.showModal(); });
    document.addEventListener('keydown', this.onKey, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', this.onKey, true);
      this.dialog()?.nativeElement.close?.();
      if (this.trigger?.isConnected) this.trigger.focus({ preventScroll: true });
    });
  }
  roomLabel() { const room = this.payment().room_number || ''; return /^room\b/i.test(room) ? room : 'Room ' + room; }
  valid() { return !this.busy() && this.returned() && this.reason().trim().length >= 5 && this.reason().trim().length <= 500; }
  cancel() { if (!this.busy() && !this.suspended()) this.cancelled.emit(); }
  next() { if (this.valid() && !this.suspended()) this.continued.emit(); }
  private readonly onKey = (event: KeyboardEvent) => {
    if (!this.dialog()?.nativeElement.open || this.suspended()) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.cancel(); }
  };
}
