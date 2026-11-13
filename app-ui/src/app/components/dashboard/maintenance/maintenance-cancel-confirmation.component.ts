import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import type { MaintenanceRequest } from './maintenance.component';

@Component({
  selector: 'app-maintenance-cancel-confirmation',
  templateUrl: './maintenance-cancel-confirmation.component.html',
  styleUrls: [
    '../shared/editor-confirmation/editor-confirmation.component.css',
    './maintenance-cancel-confirmation.component.css',
  ],
})
export class MaintenanceCancelConfirmationComponent {
  readonly request = input.required<MaintenanceRequest>();
  readonly requests = input<readonly MaintenanceRequest[]>([]);
  readonly action = input<'cancel'|'delete'>('cancel');
  readonly busy = input(false);
  readonly error = input('');
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  constructor() {
    afterNextRender(() => {
      this.dialog()?.nativeElement.showModal();
      this.dialog()
        ?.nativeElement.querySelector<HTMLButtonElement>('.maintenance-keep-request')
        ?.focus();
    });
    document.addEventListener('keydown', this.onKey, true);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('keydown', this.onKey, true);
      this.dialog()?.nativeElement.close?.();
    });
  }
  cancel(): void {
    if (!this.busy()) this.cancelled.emit();
  }
  backdrop(event: MouseEvent): void {
    const dialog = this.dialog()?.nativeElement;
    if (event.target !== dialog || !dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      this.cancel();
  }
  private readonly onKey = (event: KeyboardEvent): void => {
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancel();
    }
    if (event.key === 'Tab') {
      const buttons = [
        ...(this.dialog()?.nativeElement.querySelectorAll<HTMLElement>(
          'button:not(:disabled),summary',
        ) || []),
      ];
      const first = buttons[0],
        last = buttons.at(-1);
      if (!first) {
        event.preventDefault();
        return;
      }
      if (!buttons.includes(document.activeElement as HTMLElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };
}
