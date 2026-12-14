import { LoadingSkeletonComponent } from '../../components/shared/loading-skeleton/loading-skeleton.component';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../services/photo-preparation';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { AuthSessionService } from '../../services/auth-session.service';
import { backendUrl } from '../../services/backend-origin.interceptor';
@Component({
  imports: [LoadingSkeletonComponent],
  selector: 'app-owner-document',
  template: `<article [class.compact]="compact()" [class.verification-card]="verificationCard()">
      @let attached = local() === undefined ? !!source() : !!local();
      <header>
        <strong>{{ label() }}</strong
        ><small [class.added]="verificationCard() && attached">{{ verificationCard() && attached ? 'Added' : optional() ? 'If applicable' : 'Required' }}</small>
      </header>
      @if (description()) {<p class="document-guidance">{{ description() }}</p>}
      @if (preview()) {
        <button
          type="button"
          class="preview"
          (click)="enlarge()"
          [attr.aria-label]="'View ' + label() + ' larger'"
        >
          <img [src]="preview()" [alt]="label()" /><span>View larger ↗</span>
        </button>
      } @else {
        @if (loading()) {<app-loading-skeleton variant="media" label="Loading document" [rows]="3" />} @else if (!verificationCard() || !editable()) {<div class="empty">@if(compact()){<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="2"/><path d="M5 16c0-3 6-3 6 0m3-7h4m-4 4h4"/></svg>}<span>No document uploaded</span></div>}
      }
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      @if (editable()) {
        <footer>
          <input
            #fileInput
            type="file"
            accept="image/jpeg,image/png,image/webp"
            [disabled]="reading() || uploadDisabled()" (change)="select($event)"
          /><button type="button" class="upload" [disabled]="reading() || uploadDisabled()"
            [attr.aria-label]="verificationCard() ? (attached ? 'Replace ' : 'Upload ') + label() : null"
            (click)="fileInput.click()">
            {{ reading() ? 'Preparing photo...' : verificationCard() ? (attached ? 'Replace document' : 'Upload document') : preview() ? 'Replace photo' : 'Upload photo' }}
          </button>
          @if (preview()) {
            <button type="button" [disabled]="reading() || uploadDisabled()" (click)="removed.emit()">Remove</button>
          }
        </footer>
      }
      @if (!verificationCard()) {
        <small class="private">Private · JPG, PNG or WebP · Optimized automatically · <a class="privacy-notice-link" href="/privacy" aria-haspopup="dialog">Privacy Notice</a></small>
      }
    </article>
    @if (enlarged()) {
      <dialog #viewer [attr.aria-label]="label() + ' preview'" (cancel)="close()" (click)="backdrop($event)">
        <button type="button" class="x" aria-label="Close document preview" (click)="close()">
          ×</button
        ><img [src]="preview()" [alt]="label()" />
      </dialog>
    }`,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      article {
        display: flex;
        flex-direction: column;
        height: 100%;
        box-sizing: border-box;
        border: 1px solid #dbe6e3;
        border-radius: 10px;
        overflow: hidden;
        background: #fff;
      }
      header,
      footer {
        display: flex;
        gap: 8px;
        align-items: center;
        justify-content: space-between;
        padding: var(--owner-document-controls-padding, 10px);
        box-sizing: border-box;
        min-height: var(--owner-document-controls-height, 42px);
        flex-shrink: 0;
      }
      strong {
        font-size: 0.8rem;
      }
      small {
        font-size: 0.7rem;
        color: #657871;
      }
      .preview {
        position: relative;
        width: 100%;
        box-sizing: border-box;
        flex-shrink: 0;
        flex-grow: var(--owner-document-preview-grow, 0);
        display: block;
        height: var(--owner-document-preview-height, 140px);
        background: #eef3f1;
        border: 0;
        padding: 8px;
        cursor: zoom-in;
      }
      .preview img {
        width: 100%;
        height: 100%;
        object-fit: contain;
      }
      .preview span {
        position: absolute;
        bottom: 8px;
        left: 8px;
        border-radius: 4px;
        padding: 3px 6px;
        background: #174e49;
        color: #fff;
        font-size: 0.65rem;
      }
      .empty {
        display: grid;
        place-items: center;
        box-sizing: border-box;
        flex-shrink: 0;
        flex-grow: var(--owner-document-preview-grow, 0);
        height: var(--owner-document-preview-height, 140px);
        background: #f6f9f8;
        color: #71817c;
        font-size: 0.78rem;
      }
      label,
      footer button {
        padding: 6px 10px;
        border: 1px solid #d2e2dc;
        border-radius: 6px;
        background: #eff6f3;
        color: #116b62;
        font-size: 0.75rem;
        cursor: pointer;
      }
      input {
        display: none;
      }
      footer .upload {
        color: #116b62;
        background: #eff6f3;
        border-color: #d2e2dc;
      }
      footer button {
        color: #ac3544;
        background: #fff3f4;
        border-color: #efd0d5;
      }
      .private {
        display: block;
        margin-top: auto;
        padding: var(--owner-document-private-padding, 0 10px 10px);
      }
      p {
        color: #b22f40;
        padding: 0 10px;
        font-size: 0.75rem;
      }
      .document-guidance { margin:0; padding:8px 10px; color:#5c747e; background:#f7fafc; font-size:11px; line-height:1.45; overflow-wrap:anywhere; }
      .compact { height:auto; border-color:#cddfdb; }
      .compact header { background:#eef6fc; padding:10px 12px; min-height:42px; }
      .compact header strong { color:#285b7e; font-size:13px; }
      .compact header small { background:#fff; border:1px solid #d4e3ee; border-radius:5px; padding:2px 6px; color:#466c85; font-size:10px; }
      .compact .empty { height:100px; align-content:center; gap:6px; background:#f7fbfc; }
      .compact .empty svg { width:28px; height:28px; color:#6f9dba; }
      .compact .preview { height:120px; }
      .compact footer { justify-content:flex-start; padding:8px 10px; min-height:0; flex-wrap:wrap; }
      .compact footer button { min-height:40px; font-weight:600; }
      .compact footer .upload { background:#e6f3ed; border-color:#bad8cc; }
      .compact .private { margin:0; padding:0 10px 9px; font-size:10px; line-height:1.5; }
      @media(max-width:600px){.compact footer button{min-height:44px}.compact .preview{height:150px}}
      .verification-card {
        height: 100%;
        border-color: #d3e4de;
      }
      .verification-card header {
        min-height: 36px;
        padding: 7px 10px;
        background: #eef6f3;
      }
      .verification-card header strong {
        color: #234b45;
      }
      .verification-card header small {
        white-space: nowrap;
      }
      .verification-card header .added {
        background: #dff0e7;
        border-color: #c3e2d3;
        color: #196752;
      }
      .verification-card .document-guidance {
        padding: 6px 10px 2px;
        background: #fff;
        font-size: 12px;
      }
      .verification-card .preview {
        height: 76px;
        padding: 4px;
      }
      .verification-card footer {
        margin-top: auto;
        padding: 6px 10px 8px;
      }
      .verification-card .upload {
        min-height: 44px;
      }
      .verification-card footer button:disabled {
        opacity: .6;
        cursor: not-allowed;
      }
      dialog {
        box-sizing: border-box;
        border: 0;
        border-radius: 12px;
        padding: 56px 16px 16px;
        width: min(1000px, calc(100vw - 24px));
        height: min(860px, calc(100dvh - 32px));
        max-width: none;
        max-height: none;
        margin: auto;
        overflow: hidden;
        background: #142b2d;
      }
      dialog::backdrop {
        background: #091c23b3;
      }
      dialog > img {
        display: block;
        width: 100%;
        height: 100%;
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
      }
      .x {
        position: absolute;
        right: 8px;
        top: 5px;
        width: 44px;
        height: 44px;
        min-height: 44px;
        padding: 0;
        background: #fff;
        color: #183c38;
        border: 0;
        border-radius: 6px;
        font-size: 24px;
      }
      button:focus-visible,
      label:focus-within {
        outline: 2px solid #11786f;
        outline-offset: 2px;
      }
    `,
  ],
})
export class OwnerDocumentComponent {
  readonly label = input.required<string>();
  readonly source = input('');
  readonly local = input<string | null | undefined>();
  readonly editable = input(false);
  readonly optional = input(false);
  readonly description = input('');
  readonly compact = input(false);
  readonly verificationCard = input(false);
  readonly uploadDisabled = input(false);
  readonly selected = output<string>();
  readonly readingChanged=output<boolean>();
  readonly reading=signal(false);
  private selectionVersion=0;
  readonly removed = output<void>();
  readonly preview = signal('');
  readonly error = signal('');
  readonly loading = signal(false);
  readonly enlarged = signal(false);
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private readonly injector = inject(Injector);
  private readonly destroy = inject(DestroyRef);
  readonly viewer = viewChild<ElementRef<HTMLDialogElement>>('viewer');
  private opener?: HTMLElement;
  constructor() {
    this.destroy.onDestroy(()=>{this.selectionVersion++;if(this.reading())this.readingChanged.emit(false);});
    effect((onCleanup) => {
      this.selectionVersion++;this.reading.set(false);this.readingChanged.emit(false);
      const local = this.local(),
        url = this.source();
      let active = true,
        object = '';
      this.error.set('');
      this.loading.set(false);
      this.preview.set('');
      if (local !== undefined) {
        this.preview.set(local || '');
        return;
      }
      if (!url) return;
      this.loading.set(true);
      const request = this.http
        .get(backendUrl(url.startsWith('/') ? 'http://localhost:5000' + url : url, location), {
          headers: { Authorization: 'Bearer ' + this.session.token() },
          responseType: 'blob',
        })
        .subscribe({
          next: (blob) => {
            if (!active) return;
            object = URL.createObjectURL(blob);
            this.preview.set(object);
            this.loading.set(false);
          },
          error: () => {
            if (active) {
              this.loading.set(false);
              this.error.set('Preview could not be loaded. Reopen this application to retry.');
            }
          },
        });
      onCleanup(() => {
        active = false;
        request.unsubscribe();
        if (object) URL.revokeObjectURL(object);
      });
    });
  }
  async select(event: Event) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (!file || this.reading() || !this.editable() || this.uploadDisabled()) return;
    if (photoSelectionError(file)) { this.error.set(photoSelectionError(file)); return; }
    const version=++this.selectionVersion;this.reading.set(true);this.readingChanged.emit(true);
    try {
      const value = await photoDataUrl(file);
      if (version===this.selectionVersion && !this.destroy.destroyed) this.selected.emit(value);
    } catch(error) {
      if (version===this.selectionVersion && !this.destroy.destroyed) this.error.set(photoPreparationError(error));
    } finally {if(version===this.selectionVersion && !this.destroy.destroyed){this.reading.set(false);this.readingChanged.emit(false);}}
  }
  enlarge() {
    this.opener = document.activeElement as HTMLElement;
    this.enlarged.set(true);
    afterNextRender(() => this.viewer()?.nativeElement.showModal(), { injector: this.injector });
  }
  close() {
    this.viewer()?.nativeElement.close();
    this.enlarged.set(false);
    this.opener?.focus();
  }
  backdrop(event: MouseEvent) {
    // Popup cards are dismissed through their explicit controls.
    event.stopPropagation();
  }
}
