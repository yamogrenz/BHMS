import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { LEGAL_DOCUMENT_REVISION_DATE, PRIVACY_CONTACT, PRIVACY_NOTICE_VERSION, TERMS_OF_USE_VERSION, PRIVACY_SECTIONS, TERMS_SECTIONS } from '../../services/legal-policy';

type DocumentKind = 'privacy' | 'terms';

/** One reader for legal links, including links inside existing upload/form dialogs. */
@Component({
  selector: 'app-legal-document-popup',
  templateUrl: './legal-document-popup.component.html',
  styleUrl: './legal-document-popup.component.css',
})
export class LegalDocumentPopupComponent {
  readonly documentKind = signal<DocumentKind | null>(null);
  readonly title = computed(() => this.documentKind() === 'terms' ? 'Terms of Use' : 'Privacy Notice');
  readonly version = computed(() => this.documentKind() === 'terms' ? TERMS_OF_USE_VERSION : PRIVACY_NOTICE_VERSION);
  readonly sections = computed(() => this.documentKind() === 'terms' ? TERMS_SECTIONS : PRIVACY_SECTIONS);
  readonly revisionDate = LEGAL_DOCUMENT_REVISION_DATE;
  readonly contact = PRIVACY_CONTACT;
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');
  private readonly injector = inject(Injector);
  private opener: HTMLElement | null = null;
  private disposed = false;

  constructor() {
    afterNextRender(() => {
      document.addEventListener('click', this.onLink, true);
      document.addEventListener('keydown', this.onKey, true);
    });
    const navigation = inject(Router, { optional: true })?.events.subscribe(event => {
      if (event instanceof NavigationStart) this.close(false);
    });
    inject(DestroyRef).onDestroy(() => {
      this.disposed = true;
      this.close(false);
      navigation?.unsubscribe();
      document.removeEventListener('click', this.onLink, true);
      document.removeEventListener('keydown', this.onKey, true);
    });
  }

  private readonly onLink = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!link || link.hasAttribute('download')) return;
    const url = new URL(link.href, document.baseURI);
    if (url.origin !== location.origin || !/^\/(privacy|terms)\/?$/.test(url.pathname)) return;
    event.preventDefault();
    // Do not toggle a surrounding acknowledgment checkbox or close the underlying form/menu.
    event.stopPropagation();
    this.open(url.pathname.startsWith('/terms') ? 'terms' : 'privacy', link);
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.dialog()?.nativeElement.open) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.close();
  };

  open(kind: DocumentKind, opener?: HTMLElement): void {
    if (this.disposed) return;
    if (!this.documentKind()) this.opener = opener || document.activeElement as HTMLElement;
    this.documentKind.set(kind);
    afterNextRender(() => {
      if (this.disposed || !this.documentKind()) return;
      const dialog = this.dialog()?.nativeElement;
      if (dialog && !dialog.open) dialog.showModal();
      this.body()?.nativeElement.scrollTo?.({ top: 0 });
    }, { injector: this.injector });
  }

  goTo(id: string): void {
    const section = this.body()?.nativeElement.querySelector<HTMLElement>('#legal-popup-' + id);
    section?.scrollIntoView?.({ block: 'start' });
    section?.focus({ preventScroll: true });
  }

  cancel(event: Event): void { event.preventDefault(); event.stopPropagation(); this.close(); }

  close(restoreFocus = true): void {
    const dialog = this.dialog()?.nativeElement;
    if (dialog?.open) dialog.close();
    this.documentKind.set(null);
    const opener = this.opener;
    this.opener = null;
    if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
  }
}
