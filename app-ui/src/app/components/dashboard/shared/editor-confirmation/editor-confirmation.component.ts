import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';

import type { EditorDecision } from './editor-decision';

@Component({
  selector: 'app-editor-confirmation',
  templateUrl: './editor-confirmation.component.html',
  styleUrl: './editor-confirmation.component.css',
})
export class EditorConfirmationComponent {
  readonly decision = input.required<EditorDecision<string>>();
  readonly name = input.required<string>();
  readonly title = input('');readonly description = input('');readonly confirmLabel = input('');
  readonly changes = input<readonly string[]>([]);
  readonly busy = input(false);
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  constructor() {
    afterNextRender(() => { this.dialog()?.nativeElement.showModal(); this.dialog()?.nativeElement.querySelector<HTMLButtonElement>('.editor-keep-editing')?.focus(); });
    document.addEventListener('keydown', this.onKey, true);
    inject(DestroyRef).onDestroy(() => { document.removeEventListener('keydown', this.onKey, true); this.dialog()?.nativeElement.close?.(); });
  }
  cancel(): void { if (!this.busy()) this.cancelled.emit(); }
  backdrop(event: MouseEvent): void {
    const dialog = this.dialog()?.nativeElement;
    if (event.target !== dialog || !dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.cancel();
  }
  private readonly onKey = (event: KeyboardEvent): void => {
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.cancel(); }
    if (event.key === 'Tab') {
      const buttons = [...(this.dialog()?.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled),summary') || [])];
      const first = buttons[0], last = buttons.at(-1);
      if (!first) { event.preventDefault(); return; }
      if (!buttons.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
}
