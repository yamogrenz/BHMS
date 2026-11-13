import { afterNextRender, Component, DestroyRef, ElementRef, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { MessageMediaService, MessageVideo } from '../../../services/message-media.service';

@Component({
  selector: 'app-message-video-player',
  templateUrl: './message-video-player.component.html',
  styleUrl: './message-video-player.css',
})
export class MessageVideoPlayerComponent implements OnChanges {
  @Input({ required: true }) video!: MessageVideo;
  @Output() readonly loaded = new EventEmitter<void>();
  readonly source = signal('');
  readonly loading = signal(false);
  readonly ready = signal(false);
  readonly error = signal('');
  readonly aspectRatio = signal('16 / 9');
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly media = inject(MessageMediaService);
  private observer?: IntersectionObserver;
  private request?: Subscription;
  private videoId?: string;
  private initialized = false;
  private generation = 0;

  constructor() {
    afterNextRender(() => { this.initialized = true; this.observe(); });
    inject(DestroyRef).onDestroy(() => { this.initialized = false; this.reset(); });
  }
  ngOnChanges(): void {
    if (this.video?.id === this.videoId) return;
    this.reset();
    this.videoId = this.video?.id;
    if (this.initialized) this.observe();
  }
  private observe(): void {
    // Fetch only visible/nearby videos; history pages may contain many large files.
    if (typeof IntersectionObserver === 'undefined') { this.load(); return; }
    this.observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        this.observer?.disconnect();
        this.load();
      }
    }, { rootMargin: '120px' });
    this.observer.observe(this.host.nativeElement);
  }
  private reset(): void {
    this.generation++;
    this.request?.unsubscribe();
    this.observer?.disconnect();
    if (this.source()) URL.revokeObjectURL(this.source());
    this.source.set(''); this.loading.set(false); this.ready.set(false);
    this.error.set(''); this.aspectRatio.set('16 / 9');
  }
  load(): void {
    if (!this.video?.id || this.loading() || this.source()) return;
    const generation = this.generation;
    this.loading.set(true); this.error.set('');
    this.request = this.media.load(this.video.id).subscribe({
      next: blob => {
        if (generation !== this.generation) return;
        this.source.set(URL.createObjectURL(blob)); this.loading.set(false);
      },
      error: () => {
        if (generation !== this.generation) return;
        this.loading.set(false); this.error.set('Could not load this video.');
      },
    });
  }
  retry(): void { this.reset(); this.load(); }
  metadataLoaded(event: Event): void {
    const player = event.target as HTMLVideoElement;
    if (!this.source()) return;
    if (player.videoWidth > 0 && player.videoHeight > 0) this.aspectRatio.set(player.videoWidth + ' / ' + player.videoHeight);
    // Native preload shows the first frame without seeking or starting audio.
    this.loaded.emit();
  }
  frameReady(): void { this.ready.set(true); this.loaded.emit(); }
  playbackFailed(): void { if(this.source()) this.error.set('This video could not be played.'); }
}
