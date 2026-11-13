import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../services/photo-preparation';
import { CompactComposerDirective } from '../message-video/compact-composer.directive';
import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { MessageVideoUploadComponent } from '../message-video/message-video-upload.component';
import { MessageVideo } from '../../../services/message-media.service';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { of, switchMap, tap, timeout } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChatContact, MessagingService } from '../../../services/messaging.service';
import { EditorConfirmationComponent } from '../../dashboard/shared/editor-confirmation/editor-confirmation.component';
import { RoomPhotosComponent } from '../../dashboard/shared/room-photos/room-photos.component';
import { RecordMessageRequest } from './owner-message';

@Component({
  selector: 'app-message-owner',
  imports: [CompactComposerDirective,MessageVideoUploadComponent, FormsModule, EditorConfirmationComponent, RoomPhotosComponent],
  templateUrl: './message-owner.component.html',
  styleUrl: './message-owner.component.css',
})
export class MessageOwnerComponent {
  readonly request = input.required<RecordMessageRequest>();
  readonly closed = output<void>();
  readonly recipient = signal<ChatContact | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly sent = signal(false);
  readonly error = signal('');
  readonly discard = signal(false);
  readonly discardDecision = { editor: 'message', action: 'discard' } as const;
  readonly video=signal<MessageVideo|null>(null);
  readonly videoBusy=signal(false);
  readonly videoUpload=viewChild(MessageVideoUploadComponent);
  readonly photos = signal<string[]>([]);
  readonly readingPhotos = signal(false);
  draft = '';
  private conversationId?: number;
  private attempt?: { body: string; photos: string[]; videoId?:string; id: string };
  private readonly messaging = inject(MessagingService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly message = viewChild<ElementRef<HTMLTextAreaElement>>('message');
  private readonly previousOverflow = document.body.style.overflow;

  constructor() {
    afterNextRender(() => {
      this.dialog()?.nativeElement.showModal();
      document.body.style.overflow = 'hidden';
      this.loadRecipient();
    });
    this.destroyRef.onDestroy(() => {
      this.dialog()?.nativeElement.close();
      document.body.style.overflow = this.previousOverflow;
    });
  }
  recipientId(): number { return (this.request().tenantId ?? this.request().ownerId)!; }
  recipientRole(): 'owner' | 'tenant' { return this.request().tenantId === undefined ? 'owner' : 'tenant'; }
  context(): string { return this.request().context; }
  private prefix(): string { return `Regarding: ${this.context()}\n\n`; }
  maxLength(): number { return Math.max(0, 5000 - this.prefix().length); }
  canSend(): boolean {
    return !!this.recipient() && !this.loading() && !this.busy() && !this.readingPhotos() && !this.videoBusy() && (!!this.draft.trim() || this.photos().length > 0 || !!this.video()) && this.draft.length <= this.maxLength();
  }
  async choosePhotos(event: Event | File[]): Promise<void> {
    const input = Array.isArray(event) ? null : event.target as HTMLInputElement;
    const files = Array.isArray(event) ? event : [...(input?.files ?? [])];
    if (input) input.value = '';
    if (!files.length || this.busy() || this.readingPhotos()) return;
    if(files.some(photoSelectionError)){this.error.set(files.map(photoSelectionError).find(Boolean)!);return;}
    if (files.length + this.photos().length > 3 || files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size)) {
      this.error.set('Choose up to 3 JPG, PNG or WebP photos.');
      return;
    }
    this.readingPhotos.set(true);
    this.error.set('');
    try {
      const photos = await Promise.all(files.map(file => photoDataUrl(file, 10 * 1024 * 1024)));
      if (!this.destroyRef.destroyed) this.photos.update(current => [...current, ...photos]);
    } catch(error) {
      if (!this.destroyRef.destroyed) this.error.set(photoPreparationError(error));
    } finally {
      if (!this.destroyRef.destroyed) this.readingPhotos.set(false);
    }
  }
  removePhoto(index: number): void {
    if (this.busy() || this.readingPhotos()) return;
    this.photos.update(photos => photos.filter((_, position) => position !== index));
  }
  loadRecipient(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.messaging.contact(this.request().publicUserId || this.recipientId()).pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: recipient => {
        this.loading.set(false);
        if (recipient.id !== this.recipientId() || recipient.role !== this.recipientRole()) {
          this.error.set(`This ${this.recipientRole()} is not available for messaging.`);
          return;
        }
        this.recipient.set(recipient);
        this.message()?.nativeElement.focus({ preventScroll: true });
      },
      error: () => { this.loading.set(false); this.error.set(`Could not load the ${this.recipientRole()}. Please try again.`); },
    });
  }
  send(): void {
    if (!this.canSend()) return;
    const body = this.prefix() + this.draft.trim();
    // Reuse the request ID after a timeout so retrying cannot send the same message twice.
    if (this.attempt?.body !== body || JSON.stringify(this.attempt.photos) !== JSON.stringify(this.photos()) || this.attempt?.videoId !== this.video()?.id) this.attempt = { body, photos: [...this.photos()], videoId:this.video()?.id, id: crypto.randomUUID() };
    const attempt = this.attempt!;
    this.busy.set(true);
    this.error.set('');
    (this.conversationId ? of(this.conversationId) : this.messaging.startConversation(this.recipient()!.public_id || this.recipient()!.id))
      .pipe(
        timeout(15_000),
        tap(id => this.conversationId = id),
        switchMap(id => (attempt.videoId ? this.messaging.send(id,attempt.body,attempt.id,attempt.photos,attempt.videoId) : attempt.photos.length ? this.messaging.send(id,attempt.body,attempt.id,attempt.photos) : this.messaging.send(id,attempt.body,attempt.id)).pipe(timeout(15_000))),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe({
        next: () => { this.busy.set(false); this.sent.set(true); this.draft = ''; this.photos.set([]); this.videoUpload()?.clear(true); this.messaging.refresh(); },
        error: error => { this.busy.set(false); this.error.set(error.status === 400 || error.status === 413 ? (error.error?.message || 'Please check your message and photos.') : 'Could not confirm your message was sent. Your draft is kept. Please try again.'); },
      });
  }
  requestClose(): void {
    if (this.busy() || this.videoBusy()) return;
    if (!this.sent() && (this.draft.trim() || this.photos().length || this.video() || this.readingPhotos())) this.discard.set(true);
    else this.closed.emit();
  }
  keepEditing(): void {
    this.discard.set(false);
    queueMicrotask(() => this.message()?.nativeElement.focus({ preventScroll: true }));
  }
  openConversation(): void {
    if (!this.sent() || !this.conversationId) return;
    void this.router.navigate(['/dashboard'], { queryParams: { tab: 'messages', conversation: this.conversationId } }).then(opened => { if (opened) this.closed.emit(); });
  }
  backdrop(event: MouseEvent): void {
    const dialog = this.dialog()?.nativeElement;
    if (!dialog || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.requestClose();
  }
  keydown(event: KeyboardEvent): void {
    // Keep keys inside this dialog; the room details behind it have their own shortcuts.
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.requestClose(); }
    if (event.key !== 'Tab') return;
    const controls = [...this.dialog()!.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), a[href]')];
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
}
