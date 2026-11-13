import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../../services/photo-preparation';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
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
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';
@Component({
  selector: 'app-property-create',
  imports: [FormsModule, KaliboBarangaySelectComponent, RoomPhotosComponent, PropertyPhotoPickerComponent],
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
  readonly draftNotice = signal('');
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
    if (!form.valid || !this.detailsValid() || !this.propertyPhotos().length || this.loadingDraft() || this.readingProperty()) return;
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
    if (this.viewer()?.enlarged() || this.propertyPicker()?.viewer()?.enlarged() || this.busy() || this.reading() || this.readingProperty()) return;
    this.dialog()?.nativeElement.close();
    this.closed.emit();
  }
  backdrop(event: MouseEvent): void {
    const d = this.dialog()?.nativeElement;
    if (event.target !== d || !d) return;
    const r = d.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      this.close();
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
  private restoreDraft(): void {
    this.http.get<{payload:{property:PropertyCreateComponent['property'];permit:PropertyCreateComponent['permit'];propertyPhotos:string[];permitPhotos:string[];step:1|2}} | null>(
      'http://localhost:5000/api/boarding-houses/draft', {headers:{Authorization:'Bearer '+this.token()}}
    ).pipe(timeout(10000), takeUntilDestroyed(this.destroy), finalize(()=>this.loadingDraft.set(false))).subscribe({next:draft=>{
      if(!draft)return;
      Object.assign(this.property,draft.payload.property);Object.assign(this.permit,draft.payload.permit);this.annualExpiry();
      this.propertyPhotos.set(draft.payload.propertyPhotos??[]);this.photos.set(draft.payload.permitPhotos??[]);
      this.step.set(draft.payload.step===2&&this.detailsValid()&&this.propertyPhotos().length>0?2:1);
      this.draftNotice.set('Your saved draft is ready to continue.');this.focusStep();
    },error:()=>this.draftWarning.set('Your saved draft could not be loaded. You can still add a new property. Any saved draft remains unchanged until you save or submit.')});
  }
  saveDraft(): void {
    if(this.busy()||this.loadingDraft()||this.reading()||this.readingProperty()||!this.payloadFits())return;
    this.busy.set(true);this.error.set('');this.draftNotice.set('');
    this.http.put('http://localhost:5000/api/boarding-houses/draft',{
      property:{...this.property},permit:{...this.permit,permitYear:String(this.permit.permitYear)},
      propertyPhotos:this.propertyPhotos(),permitPhotos:this.photos(),step:this.step()
    },{headers:{Authorization:'Bearer '+this.token()}}).pipe(timeout(30000),takeUntilDestroyed(this.destroy),finalize(()=>this.busy.set(false)))
      .subscribe({next:()=>this.draftNotice.set('Draft saved. You can close this form and continue later from Add property.'),error:e=>this.error.set(e.error?.message||'Could not save the draft. Your entries are still in this form.')});
  }
  discardDraft(): void {
    if(this.busy()||this.loadingDraft()||this.reading()||this.readingProperty())return;
    this.busy.set(true);this.error.set('');
    this.http.delete('http://localhost:5000/api/boarding-houses/draft',{headers:{Authorization:'Bearer '+this.token()}})
      .pipe(takeUntilDestroyed(this.destroy),finalize(()=>this.busy.set(false))).subscribe({next:()=>{
        this.property={name:'',addressLine:'',barangay:'',municipality:'Kalibo',province:'Aklan',email:'',contactNumber:'',rules:''};
        this.permit={issuedDate:'',expiryDate:'',permitNumber:'',plateNumber:'',permitYear:'',classification:''};
        this.photos.set([]);this.propertyPhotos.set([]);this.selectedPhoto.set(0);this.step.set(1);this.draftNotice.set('');this.focusStep();
      },error:()=>this.error.set('Could not discard the saved draft. Please try again.')});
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
