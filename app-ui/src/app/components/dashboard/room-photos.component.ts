import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';

export function roomPhotoUrl(value: unknown, location = window.location): string | null {
  if (typeof value !== 'string') return null;
  try {
    const local = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
    const url = value.startsWith('/uploads/') ? new URL(value, local ? 'http://localhost:5000' : location.origin) : new URL(value);
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password) return null;
    if (!local && url.origin === 'http://localhost:5000' && url.pathname.startsWith('/uploads/')) return `${location.origin}${url.pathname}${url.search}`;
    return url.href;
  } catch { return null; }
}

@Component({
  selector:'app-room-photos', templateUrl:'./room-photos.component.html', styleUrl:'./room-photos.component.css',
  host:{'[class.photo-preview]':'preview()', '[class.viewer-only]':'viewerOnly()'},
})
export class RoomPhotosComponent {
  readonly photos = input<readonly string[] | null>();
  readonly fallback = input<string | null>();
  readonly preview = input(false);
  readonly viewerOnly = input(false);
  readonly allowLocalPreviews = input(false);
  readonly kind = input<'room' | 'property'>('room');
  readonly label = input('Room');
  readonly recordId = input<number>();
  readonly index = signal(0);
  readonly failed = signal(new Set<string>());
  readonly enlarged = signal(false);
  readonly viewerClosed = output<void>();
  private readonly viewer = viewChild<ElementRef<HTMLDialogElement>>('viewer');
  private readonly injector = inject(Injector);
  private opener?: HTMLElement;
  readonly urls = computed(() => {
    const urls = [...new Set([...(this.photos() || []),this.fallback()].map(value => {
      if (this.allowLocalPreviews() && typeof value === 'string') {
        if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z\d+/]+={0,2}$/i.test(value)) return value;
        try { if (value.startsWith('blob:') && new URL(value).origin === window.location.origin) return value; } catch { /* Invalid local preview. */ }
      }
      return roomPhotoUrl(value);
    }).filter((url): url is string => !!url))];
    return (this.viewerOnly() ? urls : urls.slice(0,5)).filter(url => !this.failed().has(url));
  });
  readonly currentIndex = computed(() => this.urls().length ? this.index() % this.urls().length : 0);
  readonly current = computed(() => this.urls()[this.currentIndex()] || null);
  constructor() {
    effect(() => { this.recordId(); untracked(() => this.closeViewer()); this.index.set(0); this.failed.set(new Set()); });
    inject(DestroyRef).onDestroy(() => { document.removeEventListener('keydown',this.viewerKey,true); this.viewer()?.nativeElement.close?.(); });
  }
  openAt(index: number, event: Event, opener?: HTMLElement): void {
    this.failed.set(new Set());
    this.index.set(Number.isSafeInteger(index) && index >= 0 ? index : 0);
    this.openViewer(event, opener);
  }
  openViewer(event: Event, opener?: HTMLElement): void {
    event.stopPropagation();
    if (!this.current() || this.preview()) return;
    this.opener = opener || (event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined);
    this.enlarged.set(true); document.addEventListener('keydown',this.viewerKey,true);
    afterNextRender(() => {
      if (!this.enlarged()) return;
      const dialog = this.viewer()?.nativeElement; dialog?.showModal(); dialog?.querySelector<HTMLButtonElement>('.photo-viewer-close')?.focus();
    }, {injector:this.injector});
  }
  closeViewer(): void {
    if (!this.enlarged()) return;
    this.viewer()?.nativeElement.close(); this.enlarged.set(false); document.removeEventListener('keydown',this.viewerKey,true);
    this.viewerClosed.emit();
    if (this.opener?.isConnected) this.opener.focus();
  }
  backdrop(event: MouseEvent): void {
    event.stopPropagation(); const dialog = this.viewer()?.nativeElement;
    if (event.target !== dialog || !dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.closeViewer();
  }
  private readonly viewerKey = (event: KeyboardEvent): void => {
    if (!this.enlarged()) return;
    // Prevent parent details dialogs from handling the viewer's keys or closing with it.
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.closeViewer(); }
    else if (['ArrowLeft','ArrowRight'].includes(event.key)) { event.preventDefault(); this.move(event.key === 'ArrowLeft' ? -1 : 1); }
    else if (event.key === 'Tab') {
      const buttons = [...(this.viewer()?.nativeElement.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])], first = buttons[0], last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
    }
  };
  move(direction: number): void { const count = this.urls().length; if (count) this.index.set((this.currentIndex()+direction+count)%count); }
  imageFailed(url: string): void { this.failed.update(values => new Set([...values,url])); }
}
