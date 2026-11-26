import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { timeout } from 'rxjs';
import { AuthSessionService } from '../../../services/auth-session.service';
import { MessageRevision } from '../../../services/message-revision';
import { ActionConfirmationComponent } from '../../dashboard/shared/action-confirmation/action-confirmation.component';

@Component({
  selector: 'app-message-actions',
  imports: [FormsModule, ActionConfirmationComponent],
  templateUrl: './message-actions.component.html',
  styleUrl: './message-actions.component.css',
})
export class MessageActionsComponent {
  readonly message = input.required<MessageRevision>();
  readonly path = input.required<string>();
  readonly target = input<HTMLElement>();
  readonly editable = input(true);
  readonly allowReply = input(true);
  readonly maxLength = input(4000);
  readonly revised = output<MessageRevision>();
  readonly replyRequested = output<MessageRevision>();
  readonly mode = signal<'edit' | 'unsend' | null>(null);
  readonly menuView = signal<'actions' | 'react'>('actions');
  readonly menuOpen = signal(false);
  readonly mobileMenu = signal(false);
  readonly left = signal(0);
  readonly top = signal(0);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly emojis = [
    { value: '👍', label: 'Like' }, { value: '❤️', label: 'Love' },
    { value: '😂', label: 'Laugh' }, { value: '😮', label: 'Surprised' },
    { value: '😢', label: 'Sad' }, { value: '🙏', label: 'Thanks' },
  ];
  draft = '';
  private revision = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private suppressClickUntil = 0;
  private start?: { id: number; x: number; y: number };
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('menu');
  private readonly session = inject(AuthSessionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    effect(onCleanup => {
      const target = this.target();
      if (!target) return;
      const listeners = new AbortController();
      target.addEventListener('pointerdown', this.pointerDown, { signal: listeners.signal });
      target.addEventListener('pointermove', this.pointerMove, { signal: listeners.signal });
      for (const event of ['pointerup', 'pointercancel', 'pointerleave'])
        target.addEventListener(event, this.cancelLongPress, { signal: listeners.signal });
      target.addEventListener('contextmenu', this.contextMenu, { signal: listeners.signal });
      target.addEventListener('click', this.clickAfterLongPress, { signal: listeners.signal, capture: true });
      onCleanup(() => { listeners.abort(); this.cancelLongPress(); });
    });
    this.destroyRef.onDestroy(() => { this.dialog()?.nativeElement.close?.(); });
  }

  private pointerDown = (event: PointerEvent): void => {
    if (!['touch', 'pen'].includes(event.pointerType) || !event.isPrimary
      || (event.target as Element).closest('button:not(:has(img)), a, input, textarea, video, app-message-actions')) return;
    this.cancelLongPress();
    this.start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.timer = setTimeout(() => {
      this.suppressClickUntil = Date.now() + 700;
      this.showMenu('actions', true);
    }, 500);
  };
  private pointerMove = (event: PointerEvent): void => {
    const start = this.start;
    if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10)
      this.cancelLongPress();
  };
  private cancelLongPress = (): void => {
    clearTimeout(this.timer);
    this.start = undefined;
  };
  private contextMenu = (event: Event): void => {
    if (this.start || Date.now() < this.suppressClickUntil) event.preventDefault();
  };
  private clickAfterLongPress = (event: Event): void => {
    if (Date.now() >= this.suppressClickUntil || (event.target as Element).closest('app-message-actions')) return;
    event.preventDefault();
    event.stopPropagation();
  };

  showMenu(view: 'actions' | 'react', mobile = window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false): void {
    if (this.busy() || this.mode() || this.message().unsent_at) return;
    this.error.set('');
    this.menuView.set(view);
    this.mobileMenu.set(mobile);
    const rect = this.host.nativeElement.getBoundingClientRect();
    this.left.set(Math.max(8, Math.min(window.innerWidth - 228, rect.right - 220)));
    this.top.set(Math.max(8, Math.min(window.innerHeight - 235, rect.bottom + 8)));
    this.menuOpen.set(true);
    const dialog = this.dialog()?.nativeElement;
    if (dialog && !dialog.open) dialog.showModal();
    this.focus('.message-menu button');
  }

  closeMenu(returnFocus = true): void {
    this.menuOpen.set(false);
    const dialog = this.dialog()?.nativeElement;
    if (dialog?.open) dialog.close();
    if (returnFocus) this.focus('.more-actions');
  }

  reply(): void {
    this.closeMenu(false);
    this.replyRequested.emit(this.message());
  }

  showReactions(): void {
    this.menuView.set('react');
    this.focus('.reaction-picker button');
  }

  open(mode: 'edit' | 'unsend'): void {
    if (!this.editable()) return;
    this.closeMenu(false);
    this.draft = this.message().body;
    this.revision = this.message().message_revision ?? 0;
    this.error.set('');
    this.mode.set(mode);
    if (mode === 'edit') this.focus('textarea');
  }

  cancel(): void {
    this.mode.set(null);
    this.error.set('');
    this.focus('.more-actions');
  }

  react(emoji: string): void {
    if (this.busy()) return;
    const next = this.message().my_reaction === emoji ? null : emoji;
    this.submit('react', { emoji: next });
  }

  save(): void {
    const mode = this.mode(), body = this.draft.trim();
    if (this.busy() || !mode || (mode === 'edit' && (!body || body.length > this.maxLength()))) return;
    this.submit(mode, { body, revision: this.revision });
  }

  private submit(action: 'edit' | 'unsend' | 'react', body: object): void {
    this.busy.set(true);
    this.error.set('');
    const url = 'http://localhost:5000/api/' + this.path() + '/' + this.message().id;
    const http = this.injector.get(HttpClient);
    const options = { headers: { Authorization: 'Bearer ' + this.session.token() } };
    const request = action === 'edit' ? http.patch<MessageRevision>(url, body, options)
      : action === 'react' ? http.put<MessageRevision>(url + '/reaction', body, options)
      : http.delete<MessageRevision>(url, options);
    request.pipe(timeout(15000), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.busy.set(false);
        if (action === 'edit') this.cancel();
        if (action === 'react') this.closeMenu();
        if (action === 'unsend') this.mode.set(null);
        this.revised.emit(result);
      },
      error: error => {
        this.busy.set(false);
        this.error.set(error.error?.message || 'Could not update this message. Try again.');
      },
    });
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }),
      { injector: this.injector });
  }
}
