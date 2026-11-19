import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'app-action-confirmation',
  templateUrl: './action-confirmation.component.html',
  styleUrls: ['../editor-confirmation/editor-confirmation.component.css', './action-confirmation.component.css'],
})
export class ActionConfirmationComponent {
  readonly appearance = input<'standard' | 'section'>('standard');
  readonly eyebrow = input('');
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly records = input<readonly string[]>([]);
  readonly destructive = input(false);
  readonly confirmLabel = input('Confirm');
  readonly cancelLabel = input('Cancel');
  readonly busyLabel = input('Saving…');
  readonly busy = input(false);
  readonly disabled = input(false);
  readonly error = input('');
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  constructor() {
    afterNextRender(() => { this.dialog()?.nativeElement.showModal(); this.dialog()?.nativeElement.querySelector<HTMLButtonElement>('.action-cancel')?.focus({preventScroll:true}); });
    document.addEventListener('keydown', this.onKey, true);
    inject(DestroyRef).onDestroy(() => { document.removeEventListener('keydown', this.onKey, true); this.dialog()?.nativeElement.close?.(); if(this.trigger?.isConnected)this.trigger.focus({preventScroll:true}); });
  }
  cancel(): void { if(!this.busy())this.cancelled.emit(); }
  confirm(): void { if(!this.busy()&&!this.disabled())this.confirmed.emit(); }
  backdrop(event: MouseEvent): void {
    // Popup cards are dismissed through their explicit controls.
    event.stopPropagation();
  }
  private readonly onKey = (event: KeyboardEvent): void => {
    const dialog=this.dialog()?.nativeElement;if(!dialog?.open)return;
    event.stopImmediatePropagation();
    if(event.key==='Escape'){event.preventDefault();this.cancel();}
    if(event.key!=='Tab')return;
    const controls=[...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],summary')];
    const first=controls[0],last=controls.at(-1);
    if(!first){event.preventDefault();return;}
    if(!controls.includes(document.activeElement as HTMLElement)){event.preventDefault();(event.shiftKey?last:first)?.focus();}
    else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
}
