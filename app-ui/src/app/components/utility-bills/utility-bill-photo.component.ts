import {
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Subscription, timeout } from 'rxjs';
import { photoDataUrl, photoPreparationError } from '../../services/photo-preparation';
import { sameCredentials } from '../../services/session-identity';

@Component({
  selector: 'app-utility-bill-photo',
  template: `<section class="bill-photo" [class.readonly]="!editable">
      <div class="photo-heading">
        <strong>{{ label }}</strong>
        @if (editable) {
          <small>Optional</small>
        }
      </div>
      @if (source) {
        <button type="button" class="photo-view" [disabled]="loading()" (click)="view()">
          @if (source.startsWith('data:image/')) {
            <img [src]="source" [alt]="label" />
          }
          <span>{{ loading() ? 'Loading photo…' : 'View photo' }}</span
          ><span aria-hidden="true">↗</span>
        </button>
      }
      @if (editable) {
        <div class="photo-actions">
          <input
            #fileInput
            type="file"
            accept="image/jpeg,image/png,image/webp"
            [attr.aria-label]="label"
            [disabled]="disabled || reading()"
            (change)="choose($event)"
          /><button type="button" [disabled]="disabled || reading()" (click)="fileInput.click()">
            {{ reading() ? 'Preparing photo…' : source ? 'Replace photo' : 'Upload photo' }}
          </button>
          @if (source) {
            <button type="button" [disabled]="disabled || reading()" (click)="changed.emit('')">
              Remove
            </button>
          }
        </div>
        <small class="photo-hint">JPG, PNG or WebP · Optimized automatically</small>
      }
      @if (error()) {
        <p class="photo-error" role="alert">{{ error() }}</p>
      }
    </section>
    @if (enlarged()) {
      <dialog
        #viewer
        class="utility-photo-viewer"
        [attr.aria-label]="label"
        (keydown)="$event.stopPropagation()"
        (cancel)="$event.preventDefault(); $event.stopPropagation(); closePreview()"
        (click)="backdrop($event)"
      >
        <header>
          <h3>{{ label }}</h3>
          <button type="button" aria-label="Close bill photo" (click)="closePreview()">×</button>
        </header>
        <img [src]="preview()" [alt]="label" />
      </dialog>
    }`,
  styleUrl: './utility-bill-photo.component.css',
})
export class UtilityBillPhotoComponent implements OnChanges {
  @Input() label = 'Bill receipt photo';
  @Input() source = '';
  @Input() token = '';
  @Input() editable = false;
  @Input() disabled = false;
  @Output() changed = new EventEmitter<string>();
  @Output() readingChanged = new EventEmitter<boolean>();
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly viewer = viewChild<ElementRef<HTMLDialogElement>>('viewer');
  readonly reading = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly enlarged = signal(false);
  readonly preview = signal('');
  private epoch = 0;
  private request?: Subscription;
  private objectUrl = '';
  private trigger?: HTMLElement;
  constructor() {
    effect(() => {
      const d = this.viewer()?.nativeElement;
      if (d && !d.open) d.showModal();
    });
    this.destroy.onDestroy(() => this.reset());
  }
  ngOnChanges(changes: SimpleChanges) {
    if (
      changes['source'] ||
      changes['editable'] ||
      (changes['token'] &&
        !sameCredentials(changes['token'].previousValue, changes['token'].currentValue))
    )
      this.reset();
  }
  private reset() {
    this.epoch++;
    this.request?.unsubscribe();
    this.request = undefined;
    this.viewer()?.nativeElement.close();
    this.enlarged.set(false);
    this.preview.set('');
    this.loading.set(false);
    if (this.reading()) {
      this.reading.set(false);
      this.readingChanged.emit(false);
    }
    this.error.set('');
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = '';
  }
  async choose(event: Event) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    input.value = '';
    if (!file || !this.editable || this.disabled || this.reading()) return;
    const epoch = ++this.epoch;
    this.error.set('');
    this.reading.set(true);
    this.readingChanged.emit(true);
    try {
      const value = await photoDataUrl(file);
      if (epoch === this.epoch && !this.destroy.destroyed) this.changed.emit(value);
    } catch (error) {
      if (epoch === this.epoch && !this.destroy.destroyed)
        this.error.set(photoPreparationError(error));
    } finally {
      if (epoch === this.epoch && !this.destroy.destroyed) {
        this.reading.set(false);
        this.readingChanged.emit(false);
      }
    }
  }
  view() {
    if (!this.source || this.loading()) return;
    this.error.set('');
    this.trigger = document.activeElement as HTMLElement;
    if (this.source.startsWith('data:image/')) {
      this.preview.set(this.source);
      this.enlarged.set(true);
      return;
    }
    if (
      !this.token ||
      !/^\/api\/payments\/utilities\/bills\/\d+\/photos\/(electricity|water)$/.test(this.source)
    ) {
      this.error.set('Could not open this bill photo.');
      return;
    }
    if (this.objectUrl) {
      this.preview.set(this.objectUrl);
      this.enlarged.set(true);
      return;
    }
    const epoch = ++this.epoch,
      token = this.token;
    this.loading.set(true);
    this.request = this.http
      .get('http://localhost:5000' + this.source, {
        headers: new HttpHeaders({ Authorization: 'Bearer ' + token }),
        responseType: 'blob',
      })
      .pipe(timeout(15000))
      .subscribe({
        next: (blob) => {
          if (epoch !== this.epoch || !sameCredentials(token, this.token)) return;
          this.loading.set(false);
          this.objectUrl = URL.createObjectURL(blob);
          this.preview.set(this.objectUrl);
          this.enlarged.set(true);
        },
        error: () => {
          if (epoch !== this.epoch) return;
          this.loading.set(false);
          this.error.set('Could not load this receipt photo. Try again.');
        },
      });
  }
  closePreview() {
    this.viewer()?.nativeElement.close();
    this.enlarged.set(false);
    this.trigger?.focus();
  }
  backdrop(event: MouseEvent) {
    // Popup cards are dismissed through their explicit controls.
    event.stopPropagation();
  }
}
