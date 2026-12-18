import { Component, DestroyRef, inject, input, model, signal } from '@angular/core';
import { photoDataUrl, photoPreparationError, photoSelectionError } from '../../services/photo-preparation';
import { RoomPhotosComponent, roomPhotoUrl } from '../dashboard/shared/room-photos/room-photos.component';

@Component({
  selector: 'app-property-photo-editor',
  imports: [RoomPhotosComponent],
  templateUrl: './property-photo-editor.component.html',
  styleUrl: './property-photo-editor.component.css',
})
export class PropertyPhotoEditorComponent {
  readonly photos = model.required<string[]>();
  readonly preparing = model(false);
  readonly propertyName = input.required<string>();
  readonly error = signal('');
  private readonly destroyRef = inject(DestroyRef);

  thumbnail(photo: string) {
    return photo.startsWith('data:image/') ? photo : roomPhotoUrl(photo);
  }

  makeCover(index: number) {
    this.error.set('');
    this.photos.update(list => [list[index], ...list.filter((_, i) => i !== index)]);
  }

  remove(index: number) {
    this.error.set('');
    this.photos.update(list => list.filter((_, i) => i !== index));
  }

  async select(input: HTMLInputElement, replace?: number) {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || this.preparing()) return;
    const list = this.photos();
    if (replace === undefined ? list.length + files.length > 5 : files.length !== 1) {
      this.error.set('Choose up to five photos in total.');
      return;
    }
    const problem = files.map(photoSelectionError).find(Boolean);
    if (problem) { this.error.set(problem); return; }
    this.error.set('');
    this.preparing.set(true);
    try {
      const prepared = await Promise.all(files.map(file => photoDataUrl(file)));
      if (this.destroyRef.destroyed) return;
      const next = [...list];
      if (replace === undefined) next.push(...prepared);
      else next[replace] = prepared[0];
      if (new Set(next).size !== next.length) {
        this.error.set('This photo is already in the listing. Choose a different photo.');
        return;
      }
      this.photos.set(next);
    } catch (error) {
      if (!this.destroyRef.destroyed) this.error.set(photoPreparationError(error));
    } finally {
      if (!this.destroyRef.destroyed) this.preparing.set(false);
    }
  }
}
