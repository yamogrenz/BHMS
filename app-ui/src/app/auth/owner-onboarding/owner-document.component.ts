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
  selector: 'app-owner-document',
  template: `<article>
      <header>
        <strong>{{ label() }}</strong
        ><small>{{ optional() ? 'If applicable' : 'Required' }}</small>
      </header>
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
        <div class="empty">{{ loading() ? 'Loading document…' : 'No document uploaded' }}</div>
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
            [disabled]="reading()" (change)="select($event)"
          /><button type="button" class="upload" [disabled]="reading()" (click)="fileInput.click()">
            {{ reading() ? 'Preparing photo...' : preview() ? 'Replace' : 'Upload' }}
          </button>
          @if (preview()) {
            <button type="button" (click)="removed.emit()">Remove</button>
          }
        </footer>
      }
      <small class="private">Private · JPG, PNG or WebP · Optimized automatically · <a class="privacy-notice-link" href="/privacy" target="_blank" rel="noopener">Privacy Notice</a></small>
    </article>
    @if (enlarged()) {
      <dialog #viewer (cancel)="close()" (click)="backdrop($event)">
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
      dialog {
        box-sizing: border-box;
        border: 0;
        border-radius: 12px;
        padding: 40px 12px 12px;
        max-width: 96vw;
        max-height: 94dvh;
        background: #142b2d;
      }
      dialog::backdrop {
        background: #091c23b3;
      }
      dialog > img {
        display: block;
        max-width: 88vw;
        max-height: 80dvh;
        object-fit: contain;
      }
      .x {
        position: absolute;
        right: 8px;
        top: 5px;
        width: 32px;
        height: 32px;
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
    if (!file || this.reading() || !this.editable()) return;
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
    if (event.target === this.viewer()?.nativeElement) {
      const r = this.viewer()!.nativeElement.getBoundingClientRect();
      if (
        event.clientX < r.left ||
        event.clientX > r.right ||
        event.clientY < r.top ||
        event.clientY > r.bottom
      )
        this.close();
    }
  }
}
