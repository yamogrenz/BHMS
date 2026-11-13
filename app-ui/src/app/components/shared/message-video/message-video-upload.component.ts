import { photoSelectionError } from '../../../services/photo-preparation';
import {
  Component,
  ElementRef,
  ViewChild,
  HostListener,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  Injector,
  inject,
  signal,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { MessageMediaService, MessageVideo } from '../../../services/message-media.service';
@Component({
  selector: 'app-message-video-upload',
  templateUrl: './message-video-upload.component.html',
  styleUrl: './message-video.css',
})
export class MessageVideoUploadComponent {
  @Input() disabled = false;
  @Input() compact = false;
  private static nextHelpId = 0;
  readonly helpId = 'message-media-limits-' + MessageVideoUploadComponent.nextHelpId++;
  readonly helpOpen = signal(false);
  @ViewChild('helpPanel') private helpPanel?: ElementRef<HTMLElement>;
  @ViewChild('helpTrigger') private helpTrigger?: ElementRef<HTMLButtonElement>;
  toggleHelp(): void {
    const panel = this.helpPanel?.nativeElement, trigger = this.helpTrigger?.nativeElement;
    if (!panel || !trigger) return;
    if (panel.matches(':popover-open')) { this.closeHelp(); return; }
    panel.showPopover(); this.helpOpen.set(true);
    const rect = trigger.getBoundingClientRect(), popup = panel.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
    const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
    panel.style.left = Math.max(left+8, Math.min(rect.right-popup.width, left+width-popup.width-8)) + 'px';
    panel.style.top = Math.max(top+8, Math.min(rect.top-popup.height-8, top+height-popup.height-8)) + 'px';
  }
  closeHelp(event?: Event): void {
    const panel = this.helpPanel?.nativeElement;
    if (!this.helpOpen()) return;
    event?.preventDefault(); event?.stopPropagation();
    panel?.hidePopover(); this.helpOpen.set(false);
    this.helpTrigger?.nativeElement.focus({preventScroll:true});
  }
  @HostListener('window:resize') closeHelpOnResize(): void { this.closeHelp(); }
  helpToggled(): void { this.helpOpen.set(!!this.helpPanel?.nativeElement.matches(':popover-open')); }
  @Input() scope: 'chat' | 'support' = 'chat';
  @Input() photoCount = 0;
  @Input() photoBusy = false;
  @Output() readonly photosSelected = new EventEmitter<File[]>();
  @Output() readonly changed = new EventEmitter<MessageVideo | null>();
  @Output() readonly busyChange = new EventEmitter<boolean>();
  readonly value = signal<MessageVideo | null>(null);
  readonly busy = signal(false);
  readonly progress = signal(0);
  readonly error = signal('');
  readonly preview = signal('');
  private readonly injector = inject(Injector);
  private get media() {
    return this.injector.get(MessageMediaService);
  }
  private readonly destroy = inject(DestroyRef);
  private upload?: Subscription;
  private sequence = 0;
  constructor() {
    this.destroy.onDestroy(() => {
      this.sequence++;
      this.upload?.unsubscribe();
      this.release();
      const value = this.value();
      if (value) this.media.remove(value.id).subscribe({ error: () => {} });
    });
  }
  private release() {
    if (this.preview()) URL.revokeObjectURL(this.preview());
    this.preview.set('');
  }
  clear(sent = false) {
    this.closeHelp();
    this.sequence++;
    this.upload?.unsubscribe();
    const value = this.value();
    if (value && !sent) this.media.remove(value.id).subscribe({ error: () => {} });
    this.value.set(null);
    this.release();
    this.error.set('');
    this.busy.set(false);
    this.busyChange.emit(false);
    this.changed.emit(null);
  }
  async chooseMedia(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || this.disabled || this.photoBusy || this.busy()) return;
    const images = files.filter(file => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type));
    const videos = files.filter(file => ['video/mp4', 'video/webm'].includes(file.type));
    if (images.length + videos.length !== files.length || files.some(file => !file.size)) {
      this.error.set('Choose JPG, PNG, WebP photos or an MP4 or WebM video.'); return;
    }
    const photoError=images.map(photoSelectionError).find(Boolean);
    if(photoError){this.error.set(photoError);return;}
    if (images.length + this.photoCount > 3) {
      this.error.set('Attach up to 3 photos per message.'); return;
    }
    if (videos.length > 1 || (videos.length && this.value())) {
      this.error.set('Attach one video per message.'); return;
    }
    if (videos.some(file => file.size > 20 * 1024 * 1024)) {
      this.error.set('Each video must be 20 MB or smaller.'); return;
    }
    this.error.set('');
    if (images.length) this.photosSelected.emit(images);
    if (videos.length) await this.choose({ target: { files: videos, value: '' } } as unknown as Event);
  }
  async choose(event: Event) {
    const input = event.target as HTMLInputElement,
      files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || this.disabled || this.busy()) return;
    if (files.length !== 1 || this.value()) {
      this.error.set('Attach one video per message.');
      return;
    }
    const file = files[0];
    if (file.size > 20 * 1024 * 1024) {
      this.error.set('Each video must be 20 MB or smaller.');
      return;
    }
    if (!file.size || !['video/mp4', 'video/webm'].includes(file.type)) {
      this.error.set('Choose an MP4 or WebM video.');
      return;
    }
    this.error.set('');
    this.progress.set(0);
    this.busy.set(true);
    this.busyChange.emit(true);
    const sequence = ++this.sequence;
    const url = URL.createObjectURL(file);
    this.preview.set(url);
    try {
      const duration = await new Promise<number>((resolve, reject) => {
        const video = document.createElement('video');
        const timer = setTimeout(() => finish(false), 10000);
        const finish = (valid: boolean) => {
          clearTimeout(timer);
          const seconds = video.duration;
          video.onloadedmetadata = video.onerror = null;
          video.removeAttribute('src');
          video.load();
          valid
            ? resolve(seconds)
            : reject(new Error('This video could not be read. Choose a valid MP4 or WebM video.'));
        };
        video.preload = 'metadata';
        video.onloadedmetadata = () => finish(true);
        video.onerror = () => finish(false);
        video.src = url;
      });
      if (this.destroy.destroyed || sequence !== this.sequence) return;
      if (!Number.isFinite(duration) || duration <= 0 || duration > 30)
        throw new Error('Videos must be 30 seconds or shorter.');
      this.upload = this.media.upload(file, this.scope).subscribe({
        next: (event) => {
          if (sequence !== this.sequence || this.destroy.destroyed) return;
          this.progress.set(event.progress);
          if (event.video) {
            this.value.set(event.video);
            this.busy.set(false);
            this.busyChange.emit(false);
            this.changed.emit(event.video);
          }
        },
        error: (error) => {
          if (sequence !== this.sequence || this.destroy.destroyed) return;
          this.error.set(error.message);
          this.busy.set(false);
          this.busyChange.emit(false);
          this.release();
        },
      });
    } catch (error) {
      if (sequence === this.sequence && !this.destroy.destroyed) {
        this.error.set((error as Error).message);
        this.busy.set(false);
        this.busyChange.emit(false);
        this.release();
      }
    }
  }
}
