import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../../services/photo-preparation';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, timeout } from 'rxjs';
import { KaliboBarangaySelectComponent } from '../../shared/kalibo-barangay-select/kalibo-barangay-select.component';
import { PropertyPhotoPickerComponent } from '../property-photo-picker/property-photo-picker.component';
import { ActionConfirmationComponent } from '../../shared/action-confirmation/action-confirmation.component';
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';
@Component({
  selector: 'app-property-create',
  imports: [LoadingSkeletonComponent, FormsModule, KaliboBarangaySelectComponent, RoomPhotosComponent, PropertyPhotoPickerComponent, ActionConfirmationComponent],
  templateUrl: './property-create.component.html',
  styleUrl: './property-create.component.css',
})
export class PropertyCreateComponent {
  readonly token = input.required<string>();
  readonly created = output<void>();
  readonly closed = output<void>();
  readonly step = signal<1 | 2>(1);
  readonly busy = signal(false);
  readonly reading = signal(false);
  readonly error = signal('');
  readonly photos = signal<string[]>([]);
  readonly selectedPhoto = signal(0);
  readonly propertyPhotos = signal<string[]>([]);
  readonly readingProperty = signal(false);
  readonly loadingDraft = signal(true);
  readonly hasSavedDraft = signal(false);
  readonly draftDirty = signal(false);
  readonly draftAction = signal<'save' | 'discard' | null>(null);
  readonly discardConfirmation = signal(false);
  readonly discardError = signal('');
  readonly canDiscardDraft = computed(() => this.hasSavedDraft() && !this.draftDirty());
  readonly draftStatus = computed(() => {
    if (this.loadingDraft()) return 'Loading draft…';
    if (this.draftAction() === 'save') return 'Saving…';
    if (this.draftAction() === 'discard') return 'Discarding…';
    if (this.draftDirty()) return 'Unsaved changes';
    return this.hasSavedDraft() ? '✓ Draft saved' : '';
  });
  readonly draftWarning = signal('');
  readonly propertyPicker = viewChild<PropertyPhotoPickerComponent>('propertyPicker');
  readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  readonly viewer = viewChild<RoomPhotosComponent>('viewer');
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private photoSequence = 0;
  property = {
    name: '',
    addressLine: '',
    barangay: '',
    municipality: 'Kalibo',
    province: 'Aklan',
    email: '',
    contactNumber: '',
    rules: '',
  };
  permit = {
    issuedDate: '',
    expiryDate: '',
    permitNumber: '',
    plateNumber: '',
    permitYear: '',
    classification: '',
  };
  private savedSnapshot = this.draftSnapshot();
  constructor() {
    afterNextRender(() => { this.dialog()?.nativeElement.showModal(); this.restoreDraft(); });
    this.destroy.onDestroy(() => {
      this.photoSequence++;
      this.dialog()?.nativeElement.close();
    });
  }
  detailsValid(): boolean {
    return !!(
      this.property.name.trim() &&
      this.property.addressLine.trim() &&
      this.property.barangay
    );
  }
  next(form: NgForm): void {
    if (this.busy() || !form.valid || !this.detailsValid() || !this.propertyPhotos().length || this.loadingDraft() || this.readingProperty()) return;
    this.error.set('');
    this.step.set(2);
    this.focusStep();
  }
  back(): void {
    if (this.busy() || this.reading() || this.readingProperty() || this.loadingDraft()) return;
    this.error.set('');
    this.step.set(1);
    this.focusStep();
  }
  private focusStep(): void {
    afterNextRender(
      () => {
        const d = this.dialog()?.nativeElement;
        const target = this.step() === 2 ? '#permit-photo-title' : 'input:not([type=file])';
        d?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
        d?.querySelector<HTMLElement>('.wizard-body')?.scrollTo(0, 0);
      },
      { injector: this.injector },
    );
  }
  close(event?: Event): void {
    event?.preventDefault();
    if (this.discardConfirmation() || this.viewer()?.enlarged() || this.propertyPicker()?.viewer()?.enlarged() || this.busy() || this.reading() || this.readingProperty()) return;
    this.dialog()?.nativeElement.close();
    this.closed.emit();
  }
  draftFooterAction(): void {
    if (this.canDiscardDraft()) this.requestDiscardDraft();
    else this.saveDraft();
  }
  requestDiscardDraft(): void {
    if (this.busy() || this.loadingDraft() || this.reading() || this.readingProperty() || !this.hasSavedDraft()) return;
    this.discardError.set('');
    this.dialog()?.nativeElement.querySelector<HTMLButtonElement>('.draft-save')?.focus({ preventScroll: true });
    this.discardConfirmation.set(true);
  }
  cancelDiscardDraft(): void {
    if (this.busy()) return;
    this.discardConfirmation.set(false);
    this.discardError.set('');
  }
  backdrop(event: MouseEvent): void {
    // Popup cards are dismissed through their explicit controls.
    event.stopPropagation();
  }
  async choose(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement,
      files = [...(input.files || [])];
    input.value = '';
    if (!files.length || this.busy() || this.reading()) return;
    if (
      files.length > 5 ||
      files.some(
        (f) =>
          !['image/jpeg', 'image/png', 'image/webp'].includes(f.type) ||
          !f.size ,
      )
    ) {
      this.error.set('Choose 1–5 JPG, PNG or WebP photos.');
      return;
    }
    if(files.some(photoSelectionError)){this.error.set(files.map(photoSelectionError).find(Boolean)!);return;}
    const sequence = ++this.photoSequence;
    this.reading.set(true);
    this.error.set('');
    try {
      const images = await Promise.all(files.map(file => photoDataUrl(file, 5 * 1024 * 1024)));
      if (sequence === this.photoSequence && !this.destroy.destroyed) {
        this.photos.set(images);
        this.draftChanged();
        this.selectedPhoto.set(0);
      }
    } catch(error) {
      if (!this.destroy.destroyed)
        this.error.set(photoPreparationError(error));
    } finally {
      if (!this.destroy.destroyed) this.reading.set(false);
    }
  }
  remove(index: number): void {
    if (this.busy() || this.reading()) return;
    this.photos.update((p) => p.filter((_, i) => i !== index));
    this.draftChanged();
    this.selectedPhoto.update((i) =>
      Math.max(0, Math.min(i - (index < i ? 1 : 0), this.photos().length - 1)),
    );
  }
  movePhoto(direction: number): void {
    const length = this.photos().length;
    if (length) this.selectedPhoto.update((i) => (i + direction + length) % length);
  }
  enlarge(index: number, event: Event): void {
    this.viewer()?.openAt(index, event, event.currentTarget as HTMLElement);
  }
  private payloadFits(): boolean {
    if ([...this.photos(), ...this.propertyPhotos()].reduce((n,p)=>n+p.length,0) > 36*1024*1024) {
      this.error.set('The photos are too large to send together. Choose smaller photos (36 MB total upload).'); return false;
    }
    return true;
  }
  private draftSnapshot() {
    return {
      property: { ...this.property },
      permit: { ...this.permit, permitYear: String(this.permit.permitYear) },
      propertyPhotos: [...this.propertyPhotos()],
      permitPhotos: [...this.photos()],
    };
  }
  draftChanged(): void {
    if (this.loadingDraft()) return;
    const saved = this.savedSnapshot;
    const samePhotos = (current: string[], previous: string[]) =>
      current.length === previous.length && current.every((photo, index) => photo === previous[index]);
    this.draftDirty.set(
      JSON.stringify(this.property) !== JSON.stringify(saved.property) ||
      JSON.stringify({ ...this.permit, permitYear: String(this.permit.permitYear) }) !== JSON.stringify(saved.permit) ||
      !samePhotos(this.propertyPhotos(), saved.propertyPhotos) ||
      !samePhotos(this.photos(), saved.permitPhotos),
    );
  }
  changePropertyPhotos(photos: string[]): void {
    this.propertyPhotos.set(photos);
    this.draftChanged();
  }
  private restoreDraft(): void {
    this.http.get<{payload:{property:PropertyCreateComponent['property'];permit:PropertyCreateComponent['permit'];propertyPhotos:string[];permitPhotos:string[];step:1|2}} | null>(
      'http://localhost:5000/api/boarding-houses/draft', {headers:{Authorization:'Bearer '+this.token()}}
    ).pipe(timeout(10000), takeUntilDestroyed(this.destroy), finalize(()=>this.loadingDraft.set(false))).subscribe({next:draft=>{
      if(!draft)return;
      Object.assign(this.property,draft.payload.property);Object.assign(this.permit,draft.payload.permit);this.annualExpiry();
      this.propertyPhotos.set(draft.payload.propertyPhotos??[]);this.photos.set(draft.payload.permitPhotos??[]);
      this.step.set(draft.payload.step===2&&this.detailsValid()&&this.propertyPhotos().length>0?2:1);
      this.savedSnapshot = this.draftSnapshot();
      this.hasSavedDraft.set(true);this.draftDirty.set(false);this.focusStep();
    },error:()=>this.draftWarning.set('Your saved draft could not be loaded. You can still add a new property. Any saved draft remains unchanged until you save or submit.')});
  }
  saveDraft(): void {
    if(this.discardConfirmation()||this.busy()||this.loadingDraft()||this.reading()||this.readingProperty()||!this.payloadFits())return;
    const snapshot = this.draftSnapshot();
    this.busy.set(true);this.draftAction.set('save');this.error.set('');
    this.http.put('http://localhost:5000/api/boarding-houses/draft',{
      ...snapshot,step:this.step()
    },{headers:{Authorization:'Bearer '+this.token()}}).pipe(timeout(30000),takeUntilDestroyed(this.destroy),finalize(()=>{
      this.busy.set(false);this.draftAction.set(null);
    })).subscribe({next:()=>{
      this.savedSnapshot = snapshot;this.hasSavedDraft.set(true);this.draftWarning.set('');this.draftChanged();
    },error:e=>this.error.set(e.error?.message||'Could not save the draft. Your entries are still in this form.')});
  }
  discardDraft(): void {
    if(!this.discardConfirmation()||this.busy()||this.loadingDraft()||this.reading()||this.readingProperty()||!this.hasSavedDraft())return;
    this.busy.set(true);this.draftAction.set('discard');this.discardError.set('');
    this.http.delete('http://localhost:5000/api/boarding-houses/draft',{headers:{Authorization:'Bearer '+this.token()}})
      .pipe(timeout(10000),takeUntilDestroyed(this.destroy),finalize(()=>{
        this.busy.set(false);this.draftAction.set(null);
      })).subscribe({next:()=>{
        this.property={name:'',addressLine:'',barangay:'',municipality:'Kalibo',province:'Aklan',email:'',contactNumber:'',rules:''};
        this.permit={issuedDate:'',expiryDate:'',permitNumber:'',plateNumber:'',permitYear:'',classification:''};
        this.photos.set([]);this.propertyPhotos.set([]);this.selectedPhoto.set(0);this.step.set(1);
        this.savedSnapshot = this.draftSnapshot();this.hasSavedDraft.set(false);this.draftDirty.set(false);this.draftWarning.set('');this.discardConfirmation.set(false);this.focusStep();
      },error:()=>this.discardError.set('Could not discard the saved draft. Your entries are still here. Please try again.')});
  }
  annualExpiry():void{if(/^\d{4}$/.test(String(this.permit.permitYear)))this.permit.expiryDate=this.permit.permitYear+'-12-31';}
  dateError(): boolean {
    return (
      !!this.permit.issuedDate &&
      !!this.permit.expiryDate &&
      this.permit.expiryDate < this.permit.issuedDate
    );
  }
  submit(form: NgForm): void {
    if (
      this.busy() ||
      this.reading() ||
      !form.valid ||
      !this.detailsValid() ||
      !this.photos().length ||
      !this.propertyPhotos().length ||
      this.readingProperty() ||
      this.loadingDraft() ||
      this.dateError()
    )
      return;
    if (!this.payloadFits()) return;
    this.busy.set(true);
    this.error.set('');
    this.http
      .post(
        'http://localhost:5000/api/boarding-houses',
        {
          ...this.property,
          name: this.property.name.trim(),
          addressLine: this.property.addressLine.trim(),
          permitImages: this.photos(),
          propertyImages: this.propertyPhotos(),
          permitDetails: { ...this.permit, permitYear: Number(this.permit.permitYear) },
        },
        { headers: { Authorization: 'Bearer ' + this.token() } },
      )
      .pipe(
        timeout(30000),
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          this.dialog()?.nativeElement.close();
          this.created.emit();
        },
        error: (e) =>
          this.error.set(
            e.error?.message ||
              'Could not submit your property. Your entries are kept; please try again.',
          ),
      });
  }
}
