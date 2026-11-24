import { Component, DestroyRef, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { AuthSessionService } from '../../services/auth-session.service';

@Component({
  selector: 'app-sign-out-progress',
  template: `
    @if (session.signingOut()) {
      <dialog #surface class="signout-surface" aria-labelledby="signout-title" aria-describedby="signout-description"
        (cancel)="$event.preventDefault()" (keydown)="$event.stopPropagation()">
        <section class="signout-content" [attr.aria-busy]="!session.signOutError()">
          <span class="signout-brand">KALI<span>rent</span></span>
          @if (session.signOutError()) {
            <h1 id="signout-title">{{ session.signOutRevoked() ? 'You are signed out' : 'Sign-out interrupted' }}</h1>
            <p id="signout-description" role="alert">{{ session.signOutError() }}</p>
            <div class="signout-actions">
              @if (!session.signOutRevoked()) {
                <button type="button" class="secondary" (click)="session.cancelLogout()">Back to account</button>
              }
              <button type="button" class="primary" (click)="retry()">{{ session.signOutRevoked() ? 'Continue' : 'Try again' }}</button>
            </div>
          } @else {
            <span class="signout-spinner" [class.visible]="showSpinner()" aria-hidden="true"></span>
            <h1 id="signout-title" role="status" aria-live="polite">Signing out…</h1>
            <p id="signout-description">Securely ending your session.</p>
          }
        </section>
      </dialog>
    }
  `,
  styleUrl: './sign-out-progress.component.css',
})
export class SignOutProgressComponent {
  readonly session = inject(AuthSessionService);
  readonly showSpinner = signal(false);
  private readonly surface = viewChild<ElementRef<HTMLDialogElement>>('surface');
  constructor() {
    effect(onCleanup => {
      const pending = this.session.signingOut() && !this.session.signOutError();
      this.showSpinner.set(false);
      const timer = pending ? setTimeout(() => this.showSpinner.set(true), 150) : undefined;
      onCleanup(() => clearTimeout(timer));
    });
    effect(onCleanup => {
      const dialog = this.surface()?.nativeElement;
      if (!dialog) return;
      const previous = document.activeElement;
      dialog.showModal();
      dialog.focus();
      onCleanup(() => {
        if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
      });
    });
    inject(DestroyRef).onDestroy(() => this.surface()?.nativeElement.close());
  }
  retry(): void { void this.session.retryLogout().catch(() => { /* The screen presents the error. */ }); }
}
