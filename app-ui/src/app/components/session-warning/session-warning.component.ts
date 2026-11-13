import { Component, ElementRef, HostListener, computed, effect, inject, signal, viewChild } from '@angular/core';
import { AuthSessionService } from '../../services/auth-session.service';
import { Router } from '@angular/router';

@Component({
  selector: 'app-session-warning',
  template: `
    @if (session.warning(); as warning) {
      <dialog #surface class="session-shade" (cancel)="$event.preventDefault()">
        <section #dialog class="session-dialog" role="alertdialog" aria-modal="true"
          aria-labelledby="session-title" aria-describedby="session-description" tabindex="-1">
          <span class="session-clock" aria-hidden="true">◷</span>
          <h2 id="session-title">{{ warning.absolute ? 'Please sign in again soon' : 'Still there?' }}</h2>
          <p id="session-description">{{ warning.absolute
            ? 'Your session is reaching its security time limit. Sign in again to continue.'
            : 'Your session will end soon because you have been inactive. Stay signed in to continue your work.' }}</p>
          <p class="session-countdown">Signing out in <strong>{{ countdown() }}</strong></p>
          @if (session.sessionError() || error()) { <p class="session-error" role="alert">{{ error() || session.sessionError() }}</p> }
          <div class="session-actions">
            <button type="button" class="session-secondary" (click)="signOut()" [disabled]="busy() || session.continuing()">Sign out</button>
            @if (!warning.absolute) {
              <button type="button" class="session-primary" (click)="session.staySignedIn()" [disabled]="session.continuing() || busy()">
                {{ session.continuing() ? 'Continuing…' : 'Stay signed in' }}
              </button>
            }
          </div>
        </section>
      </dialog>
    }
  `,
  styleUrl: './session-warning.component.css',
})
export class SessionWarningComponent {
  readonly session = inject(AuthSessionService);
  private readonly router = inject(Router);
  readonly busy = signal(false);
  readonly error = signal('');
  private readonly surface = viewChild<ElementRef<HTMLDialogElement>>('surface');
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  readonly countdown = computed(() => {
    const seconds = this.session.warning()?.seconds || 0;
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  });
  constructor() {
    effect(onCleanup => {
      const element = this.dialog()?.nativeElement;
      if (!element) return;
      const previous = document.activeElement;
      const surface = this.surface()?.nativeElement;
      if (surface && !surface.open) surface.showModal?.();
      element.focus();
      onCleanup(() => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); });
    });
  }
  @HostListener('document:keydown', ['$event'])
  trapFocus(event: KeyboardEvent): void {
    const element = this.dialog()?.nativeElement;
    if (!element || event.key !== 'Tab') return;
    const buttons = [...element.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === element)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !element.contains(document.activeElement))) {
      event.preventDefault(); first.focus();
    }
  }
  async signOut(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try { await this.session.logout(); await this.router.navigateByUrl('/auth/login', { replaceUrl: true }); }
    catch { this.error.set('Could not sign out. Check your connection and try again.'); }
    finally { this.busy.set(false); }
  }
}
