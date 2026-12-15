import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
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

type SavedPropertyDraft = {
  property: PropertyCreateComponent['property'];
  propertyPhotos: string[];
  permit?: Record<string, string>;
  permitPhotos?: string[];
};

@Component({
  selector: 'app-property-create',
  imports: [LoadingSkeletonComponent, FormsModule, KaliboBarangaySelectComponent, PropertyPhotoPickerComponent, ActionConfirmationComponent],
  templateUrl: './property-create.component.html',
  styleUrl: './property-create.component.css',
})
export class PropertyCreateComponent {
  readonly token = input.required<string>();
  readonly created = output<void>();
  readonly closed = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly propertyPhotos = signal<string[]>([]);
  readonly readingProperty = signal(false);
  readonly loadingDraft = signal(true);
  readonly hasSavedDraft = signal(false);
  readonly draftDirty = signal(false);
  readonly draftAction = signal<'save' | 'discard' | null>(null);
  readonly discardConfirmation = signal(false);
  readonly closeConfirmation = signal(false);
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
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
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
  private legacyPermitDraft: Pick<SavedPropertyDraft, 'permit' | 'permitPhotos'> = {};
  private savedSnapshot = this.draftSnapshot();
  constructor() {
    afterNextRender(() => { this.dialog()?.nativeElement.showModal(); this.restoreDraft(); });
    this.destroy.onDestroy(() => {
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
  private focusPropertyName(): void {
    afterNextRender(
      () => {
        const d = this.dialog()?.nativeElement;
        d?.querySelector<HTMLElement>('[name=propertyName]')?.focus({ preventScroll: true });
        d?.querySelector<HTMLElement>('.wizard-body')?.scrollTo(0, 0);
      },
      { injector: this.injector },
    );
  }
  close(event?: Event): void {
    event?.preventDefault();
    if (this.closeConfirmation() || this.discardConfirmation() || this.propertyPicker()?.viewer()?.enlarged() || this.busy() || this.readingProperty()) return;
    const { name, addressLine, barangay, email, contactNumber, rules } = this.property;
    if (this.propertyPhotos().length || [name, addressLine, barangay, email, contactNumber, rules].some(value => value.trim())) {
      this.error.set('');
      this.closeConfirmation.set(true);
      return;
    }
    this.finishClose();
  }
  cancelClose(): void {
    if (this.busy()) return;
    this.closeConfirmation.set(false);
    this.error.set('');
  }
  confirmClose(): void {
    if (!this.closeConfirmation() || this.busy()) return;
    this.draftChanged();
    if (this.hasSavedDraft() && !this.draftDirty()) this.finishClose();
    else this.saveDraft(true);
  }
  private finishClose(): void {
    this.closeConfirmation.set(false);
    this.dialog()?.nativeElement.close();
    this.closed.emit();
  }
  draftFooterAction(): void {
    if (this.canDiscardDraft()) this.requestDiscardDraft();
    else this.saveDraft();
  }
  requestDiscardDraft(): void {
    if (this.busy() || this.loadingDraft() || this.readingProperty() || !this.hasSavedDraft()) return;
    this.discardError.set('');
    this.dialog()?.nativeElement.querySelector<HTMLButtonElement>('.draft-save')?.focus({ preventScroll: true });
    this.discardConfirmation.set(true);
  }
  cancelDiscardDraft(): void {
    if (this.busy()) return;
    this.discardConfirmation.set(false);
    this.discardError.set('');
  }
  private payloadFits(photos: readonly string[]): boolean {
    if (photos.reduce((n,p)=>n+p.length,0) > 36*1024*1024) {
      this.error.set('The photos are too large to send together. Choose smaller photos (36 MB total upload).'); return false;
    }
    return true;
  }
  private draftSnapshot() {
    return {
      property: { ...this.property },
      propertyPhotos: [...this.propertyPhotos()],
    };
  }
  draftChanged(): void {
    if (this.loadingDraft()) return;
    const saved = this.savedSnapshot;
    const samePhotos = (current: string[], previous: string[]) =>
      current.length === previous.length && current.every((photo, index) => photo === previous[index]);
    this.draftDirty.set(
      JSON.stringify(this.property) !== JSON.stringify(saved.property) ||
      !samePhotos(this.propertyPhotos(), saved.propertyPhotos),
    );
  }
  changePropertyPhotos(photos: string[]): void {
    this.propertyPhotos.set(photos);
    this.draftChanged();
  }
  private restoreDraft(): void {
    this.http.get<{payload: SavedPropertyDraft} | null>(
      'http://localhost:5000/api/boarding-houses/draft', {headers:{Authorization:'Bearer '+this.token()}}
    ).pipe(timeout(10000), takeUntilDestroyed(this.destroy), finalize(()=>this.loadingDraft.set(false))).subscribe({next:draft=>{
      if(!draft)return;
      Object.assign(this.property, draft.payload.property);
      this.propertyPhotos.set(draft.payload.propertyPhotos ?? []);
      this.legacyPermitDraft = { permit: draft.payload.permit, permitPhotos: draft.payload.permitPhotos };
      this.savedSnapshot = this.draftSnapshot();
      this.hasSavedDraft.set(true);this.draftDirty.set(false);this.focusPropertyName();
    },error:()=>this.draftWarning.set('Your saved draft could not be loaded. You can still add a new property. Any saved draft remains unchanged until you save or submit.')});
  }
  saveDraft(closeAfterSave = false): void {
    if (this.closeConfirmation() !== closeAfterSave || this.discardConfirmation() || this.busy() || this.loadingDraft() || this.readingProperty()) return;
    if (!this.payloadFits([...this.propertyPhotos(), ...(this.legacyPermitDraft.permitPhotos ?? [])])) return;
    const snapshot = this.draftSnapshot();
    this.busy.set(true);this.draftAction.set('save');this.error.set('');
    this.http.put('http://localhost:5000/api/boarding-houses/draft',{
      ...snapshot, ...this.legacyPermitDraft
    },{headers:{Authorization:'Bearer '+this.token()}}).pipe(timeout(30000),takeUntilDestroyed(this.destroy),finalize(()=>{
      this.busy.set(false);this.draftAction.set(null);
    })).subscribe({next:()=>{
      this.savedSnapshot = snapshot;this.hasSavedDraft.set(true);this.draftWarning.set('');this.draftChanged();
      if (closeAfterSave && !this.draftDirty()) this.finishClose();
    },error:e=>this.error.set(e.error?.message||'Could not save the draft. Your entries are still in this form.')});
  }
  discardDraft(): void {
    if(!this.discardConfirmation()||this.busy()||this.loadingDraft()||this.readingProperty()||!this.hasSavedDraft())return;
    this.busy.set(true);this.draftAction.set('discard');this.discardError.set('');
    this.http.delete('http://localhost:5000/api/boarding-houses/draft',{headers:{Authorization:'Bearer '+this.token()}})
      .pipe(timeout(10000),takeUntilDestroyed(this.destroy),finalize(()=>{
        this.busy.set(false);this.draftAction.set(null);
      })).subscribe({next:()=>{
        this.property={name:'',addressLine:'',barangay:'',municipality:'Kalibo',province:'Aklan',email:'',contactNumber:'',rules:''};
        this.legacyPermitDraft = {};
        this.propertyPhotos.set([]);
        this.savedSnapshot = this.draftSnapshot();this.hasSavedDraft.set(false);this.draftDirty.set(false);this.draftWarning.set('');this.discardConfirmation.set(false);this.focusPropertyName();
      },error:()=>this.discardError.set('Could not discard the saved draft. Your entries are still here. Please try again.')});
  }
  submit(form: NgForm): void {
    if (
      this.busy() ||
      !form.valid ||
      !this.detailsValid() ||
      !this.propertyPhotos().length ||
      this.readingProperty() ||
      this.loadingDraft() ||
      this.closeConfirmation() ||
      this.discardConfirmation()
    )
      return;
    if (!this.payloadFits(this.propertyPhotos())) return;
    this.busy.set(true);
    this.error.set('');
    this.http
      .post(
        'http://localhost:5000/api/boarding-houses',
        {
          ...this.property,
          name: this.property.name.trim(),
          addressLine: this.property.addressLine.trim(),
          propertyImages: this.propertyPhotos(),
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
