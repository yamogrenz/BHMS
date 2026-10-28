import { automaticRefresh } from '../../../services/automatic-refresh';
import { finalize, timeout } from 'rxjs';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  Input,
  Output,
  EventEmitter,
  SimpleChanges,
  OnChanges,
  OnDestroy,
  OnInit,
  ViewChild,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { User } from '../../../models';
import { RecordActivityService } from '../../../services/record-activity.service';
import { RecordActivityDirective } from '../shared/record-activity/record-activity.directive';
import { transientMessage } from '../../../services/transient-message';
import { ResponsiveFiltersComponent } from '../shared/responsive-filters/responsive-filters.component';
import { MaintenanceCancelConfirmationComponent } from './maintenance-cancel-confirmation.component';
import { RoomPhotosComponent } from '../shared/room-photos/room-photos.component';
import { EditorConfirmationComponent } from '../shared/editor-confirmation/editor-confirmation.component';

type RequestStatus = 'pending' | 'in_progress' | 'resolved' | 'declined' | 'cancelled';
interface MaintenanceEvent {
  id: number;
  actor_role: string;
  actor_name: string;
  from_status: RequestStatus | null;
  to_status: RequestStatus;
  note: string;
  created_at: string;
}
export interface MaintenanceRequest {
  id: number;
  lease_id: number;
  room_id: number;
  title: string;
  description: string;
  category: string;
  priority: string;
  status: RequestStatus;
  owner_response: string;
  version: number;
  room_number: string;
  property_name: string;
  tenant_name: string;
  owner_name: string;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  events?: MaintenanceEvent[];
  photo_count?: number;
  photos?: string[];
}
interface MaintenanceRoom {
  lease_id: number;
  room_id: number;
  room_number: string;
  property_name: string;
  owner_name: string;
}
@Component({
  selector: 'app-maintenance-requests',
  imports: [
    CommonModule,
    FormsModule,
    EditorConfirmationComponent,
    RoomPhotosComponent,
    ResponsiveFiltersComponent,
    MaintenanceCancelConfirmationComponent,
    RecordActivityDirective,
  ],
  templateUrl: './maintenance.component.html',
  styleUrls: [
    './maintenance.component.css',
    './maintenance-photos.css',
    './maintenance-details.css',
    './maintenance-records.css',
  ],
})
export class MaintenanceComponent implements OnChanges, OnInit, OnDestroy {
  @Input({ required: true }) user!: User;
  @Input({ required: true }) token = '';
  @Input() requestedRecord: { id: number; sequence: number } | null = null;
  @Output() readonly recordsChanged = new EventEmitter<MaintenanceRequest[]>();
  @Output() readonly recordOpened = new EventEmitter<number>();
  readonly activity = inject(RecordActivityService);
  @ViewChild('requestDialog') private dialog?: ElementRef<HTMLDialogElement>;
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly api = 'http://localhost:5000/api/maintenance';
  private session = 0;
  private listVersion = 0;
  private detailVersion = 0;
  private stopAutoRefresh?: () => void;
  private pendingLists = 0;
  private trigger?: HTMLElement;
  private initialLeaseId = '';
  private cancelFromRow = false;
  readonly requests = signal<MaintenanceRequest[]>([]);
  readonly rooms = signal<MaintenanceRoom[]>([]);
  readonly loading = signal(false);
  readonly modalLoading = signal(false);
  readonly busy = signal(false);
  readonly listError = signal('');
  readonly error = signal('');
  readonly success = transientMessage();
  readonly mode = signal<'create' | 'detail' | null>(null);
  readonly selected = signal<MaintenanceRequest | null>(null);
  readonly reviewing = signal(false);
  readonly decision = signal<'save' | 'discard' | null>(null);
  readonly cancelling = signal(false);
  readonly reloadAfterDiscard = signal(false);
  readonly search = signal('');
  readonly status = signal('all');
  readonly priorityFilter = signal('all');
  readonly photos = signal<string[]>([]);
  readonly readingPhotos = signal(false);
  readonly photoError = signal('');
  private photoVersion = 0;
  readonly categories = [
    'plumbing',
    'electrical',
    'appliance',
    'structural',
    'pest',
    'cleaning',
    'other',
  ];
  readonly priorities = ['low', 'normal', 'high'];
  readonly statuses: RequestStatus[] = [
    'pending',
    'in_progress',
    'resolved',
    'declined',
    'cancelled',
  ];
  leaseId = '';
  title = '';
  description = '';
  category = 'other';
  priority = 'normal';
  clientRequestId = '';
  editStatus: RequestStatus = 'pending';
  ownerNote = '';
  readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    const order: Record<string, number> = {
      pending: 0,
      in_progress: 1,
      resolved: 2,
      declined: 2,
      cancelled: 2,
    };
    const priorities: Record<string, number> = { high: 0, normal: 1, low: 2 };
    return this.requests()
      .filter(
        (row) =>
          (this.status() === 'all' || row.status === this.status()) &&
          (this.priorityFilter() === 'all' || row.priority === this.priorityFilter()) &&
          (!query ||
            [
              row.title,
              row.description,
              row.room_number,
              row.property_name,
              row.tenant_name,
              row.owner_name,
            ]
              .join(' ')
              .toLowerCase()
              .includes(query)),
      )
      .sort(
        (a, b) =>
          order[a.status] - order[b.status] ||
          priorities[a.priority] - priorities[b.priority] ||
          Date.parse(b.created_at) - Date.parse(a.created_at) ||
          Number(b.id) - Number(a.id),
      );
  });
  readonly filterSummary = computed(() =>
    [
      this.status() === 'all' ? 'All statuses' : this.label(this.status()),
      this.priorityFilter() === 'all' ? '' : this.label(this.priorityFilter()) + ' priority',
      this.search().trim() ? 'Search: ' + this.search().trim() : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );
  resetFilters(): void {
    this.search.set('');
    this.status.set('all');
    this.priorityFilter.set('all');
  }
  readonly pendingCount = computed(
    () => this.requests().filter((row) => row.status === 'pending').length,
  );
  readonly progressCount = computed(
    () => this.requests().filter((row) => row.status === 'in_progress').length,
  );
  readonly resolvedCount = computed(
    () => this.requests().filter((row) => row.status === 'resolved').length,
  );
  readonly changedElsewhere = computed(() => {
    const selected = this.selected();
    return (
      !!selected &&
      this.requests().some(
        (row) => Number(row.id) === Number(selected.id) && row.version > selected.version,
      )
    );
  });
  ngOnChanges(changes?: SimpleChanges): void {
    if (!changes || changes['user'] || changes['token']) {
      this.session++;
      this.pendingLists = 0;
      this.listVersion++;
      this.detailVersion++;
      this.forceClose();
      this.requests.set([]);
      this.rooms.set([]);
      this.busy.set(false);
      this.success.set('');
      if (this.token && ['tenant', 'owner'].includes(this.user?.role)) this.load();
    }
    if (
      changes?.['requestedRecord'] &&
      this.requestedRecord &&
      this.user.role === 'owner' &&
      this.token &&
      Number.isSafeInteger(this.requestedRecord.id) &&
      this.requestedRecord.id > 0
    ) {
      this.resetFilters();
      this.openRequest(this.requestedRecord.id);
    }
  }

  ngOnInit(): void {
    this.stopAutoRefresh = automaticRefresh(() => {
      if (!this.busy() && !this.loading() && !this.pendingLists && this.token) this.load(true);
    });
  }
  ngOnDestroy(): void {
    this.session++;
    this.photoVersion++;
    this.stopAutoRefresh?.();
    this.dialog?.nativeElement.close?.();
  }
  private headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${this.token}` });
  }
  private normalize(row: MaintenanceRequest): MaintenanceRequest {
    return {
      ...row,
      id: Number(row.id),
      lease_id: Number(row.lease_id),
      room_id: Number(row.room_id),
      version: Number(row.version),
    };
  }
  label(value: string): string {
    return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }
  load(quiet = false): void {
    if (this.busy()) return;
    const session = this.session,
      version = ++this.listVersion;
    if (!quiet) this.loading.set(true);
    this.pendingLists++;
    this.http
      .get<MaintenanceRequest[]>(this.api, { headers: this.headers() })
      .pipe(timeout(15_000), finalize(() => { if (session === this.session) this.pendingLists = Math.max(0, this.pendingLists - 1); }), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          if (session === this.session && version === this.listVersion) {
            this.requests.set(rows.map((row) => this.normalize(row)));
            this.recordsChanged.emit(this.requests());
            this.loading.set(false);
            this.listError.set('');
          }
        },
        error: (error) => {
          if (session === this.session && version === this.listVersion) {
            this.loading.set(false);
            this.listError.set(
              error.error?.message ?? 'Could not load maintenance requests. Try again.',
            );
          }
        },
      });
  }
  private showDialog(): void {
    afterNextRender(
      () => {
        if (!this.mode() || !this.dialog) return;
        const dialog = this.dialog.nativeElement;
        if (!dialog.open) dialog.showModal();
        dialog.querySelector<HTMLElement>('.maintenance-close')?.focus();
      },
      { injector: this.injector },
    );
  }
  private newRequestId(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    // getRandomValues also supports local HTTP phone previews without randomUUID.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join('-');
  }
  openCreate(): void {
    if (this.user.role !== 'tenant' || this.busy()) return;
    this.trigger =
      document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.mode.set('create');
    this.selected.set(null);
    this.error.set('');
    this.decision.set(null);
    this.cancelling.set(false);
    this.modalLoading.set(true);
    this.title = '';
    this.description = '';
    this.category = 'other';
    this.priority = 'normal';
    this.leaseId = '';
    this.initialLeaseId = '';
    this.clientRequestId = this.newRequestId();
    this.showDialog();
    const session = this.session;
    this.http
      .get<MaintenanceRoom[]>(`${this.api}/options`, { headers: this.headers() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rooms) => {
          if (session === this.session && this.mode() === 'create') {
            this.rooms.set(rooms);
            this.leaseId = String(rooms[0]?.lease_id ?? '');
            this.initialLeaseId = this.leaseId;
            this.modalLoading.set(false);
          }
        },
        error: (error) => {
          if (session === this.session && this.mode() === 'create') {
            this.modalLoading.set(false);
            this.error.set(error.error?.message ?? 'Could not load your leased rooms.');
          }
        },
      });
  }
  recordKey(event: KeyboardEvent, id: number): void {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.openRequest(id);
    }
  }
  openCancellation(request: MaintenanceRequest, event: Event): void {
    event.stopPropagation();
    if (
      this.user.role !== 'tenant' ||
      request.status !== 'pending' ||
      this.busy() ||
      this.modalLoading()
    )
      return;
    this.openRequest(request.id, true);
  }
  openReview(request: MaintenanceRequest, event: Event): void {
    event.stopPropagation();
    if (this.user.role !== 'owner' || this.busy() || this.modalLoading()) return;
    this.openRequest(request.id, false, ['pending', 'in_progress'].includes(request.status));
  }
  openRequest(id: number, cancel = false, review = false): void {
    if (this.busy()) return;
    this.cancelFromRow = cancel;
    this.reviewing.set(review && this.user.role === 'owner');
    this.trigger =
      document.activeElement instanceof HTMLElement ? document.activeElement : this.trigger;
    const session = this.session,
      version = ++this.detailVersion;
    this.mode.set('detail');
    this.selected.set(null);
    this.error.set('');
    this.decision.set(null);
    this.cancelling.set(false);
    this.modalLoading.set(true);
    this.ownerNote = '';
    if (!cancel) this.showDialog();
    this.http
      .get<MaintenanceRequest>(`${this.api}/${id}`, { headers: this.headers() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          if (
            session === this.session &&
            version === this.detailVersion &&
            this.mode() === 'detail'
          ) {
            this.selected.set(this.normalize(row));
            if (this.user.role === 'owner') this.activity.open('maintenance', Number(row.id));
            this.recordOpened.emit(Number(row.id));
            this.editStatus = row.status;
            if (!['pending', 'in_progress'].includes(row.status)) this.reviewing.set(false);
            this.modalLoading.set(false);
            if (cancel) {
              if (row.status === 'pending') this.requestCancel();
              else this.showDialog();
            }
          }
        },
        error: (error) => {
          if (session === this.session && version === this.detailVersion) {
            this.modalLoading.set(false);
            this.error.set(error.error?.message ?? 'Could not load this request.');
            if (cancel) this.showDialog();
          }
        },
      });
  }
  async addPhotos(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length || this.busy() || this.readingPhotos() || this.mode() !== 'create') return;
    this.photoError.set('');
    if (this.photos().length + files.length > 3) {
      this.photoError.set('You can attach up to 3 photos. Remove one to add another.');
      return;
    }
    if (
      files.some(
        (file) =>
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
          !file.size ||
          file.size > 2 * 1024 * 1024,
      )
    ) {
      this.photoError.set('Choose JPG, PNG or WebP photos, at most 2 MB each.');
      return;
    }
    const version = ++this.photoVersion;
    this.readingPhotos.set(true);
    try {
      const photos = await Promise.all(
        files.map(
          (file) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                typeof reader.result === 'string'
                  ? resolve(reader.result)
                  : reject(new Error('Invalid photo'));
              reader.onerror = () => reject(new Error('Photo could not be read'));
              reader.onabort = () => reject(new Error('Photo reading interrupted'));
              reader.readAsDataURL(file);
            }),
        ),
      );
      if (version === this.photoVersion && this.mode() === 'create')
        this.photos.update((current) => [...current, ...photos]);
    } catch {
      if (version === this.photoVersion)
        this.photoError.set('Could not read these photos. Please choose them again.');
    } finally {
      if (version === this.photoVersion) this.readingPhotos.set(false);
    }
  }
  removePhoto(index: number): void {
    if (this.busy() || this.readingPhotos()) return;
    this.photos.update((photos) => photos.filter((_, position) => position !== index));
    this.photoError.set('');
  }
  canSubmit(): boolean {
    return (
      !this.busy() &&
      !this.modalLoading() &&
      !this.readingPhotos() &&
      !!this.rooms().find((room) => String(room.lease_id) === this.leaseId) &&
      this.title.trim().length >= 3 &&
      this.title.length <= 120 &&
      this.description.trim().length >= 10 &&
      this.description.length <= 2000
    );
  }
  submit(): void {
    if (this.mode() !== 'create' || !this.canSubmit()) return;
    const session = this.session;
    this.busy.set(true);
    this.error.set('');
    this.listVersion++;
    this.loading.set(false);
    const body = {
      leaseId: Number(this.leaseId),
      clientRequestId: this.clientRequestId,
      title: this.title.trim(),
      description: this.description.trim(),
      category: this.category,
      priority: this.priority,
      photos: [...this.photos()],
    };
    this.http
      .post<MaintenanceRequest>(this.api, body, { headers: this.headers() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          if (session === this.session) {
            this.busy.set(false);
            this.merge(row);
            this.forceClose();
            this.success.set('Maintenance request sent to your property owner.');
          }
        },
        error: (error) => {
          if (session === this.session) {
            this.busy.set(false);
            this.error.set(
              error.error?.message ??
                'Could not confirm submission. Check your requests before trying again.',
            );
          }
        },
      });
  }
  canUpdate(): boolean {
    return (
      this.user.role === 'owner' &&
      !!this.selected() &&
      ['pending', 'in_progress'].includes(this.selected()!.status)
    );
  }
  hasUpdate(): boolean {
    const row = this.selected();
    return (
      !!row &&
      (this.editStatus !== row.status ||
        (!!this.ownerNote.trim() && this.ownerNote.trim() !== row.owner_response))
    );
  }
  validUpdate(): boolean {
    return (
      this.canUpdate() &&
      this.hasUpdate() &&
      this.ownerNote.length <= 1000 &&
      (this.editStatus !== 'declined' || this.ownerNote.trim().length >= 5)
    );
  }
  changes(): string[] {
    const row = this.selected();
    return row
      ? [
          ...(this.editStatus !== row.status
            ? [`Status: ${this.label(row.status)} → ${this.label(this.editStatus)}`]
            : []),
          ...(this.ownerNote.trim() && this.ownerNote.trim() !== row.owner_response
            ? ['Response to tenant']
            : []),
        ]
      : [];
  }
  hasDraft(): boolean {
    return this.mode() === 'create'
      ? this.photos().length > 0 ||
          this.readingPhotos() ||
          !!this.title ||
          !!this.description ||
          this.category !== 'other' ||
          this.priority !== 'normal' ||
          this.leaseId !== this.initialLeaseId
      : this.canUpdate() && this.hasUpdate();
  }
  requestSave(): void {
    if (!this.busy() && this.validUpdate()) {
      this.error.set('');
      this.decision.set('save');
    }
  }
  requestCancel(): void {
    if (!this.busy() && this.user.role === 'tenant' && this.selected()?.status === 'pending') {
      this.cancelling.set(true);
      this.error.set('');
    }
  }
  dismissCancellation(): void {
    if (this.busy()) return;
    this.cancelling.set(false);
    if (this.cancelFromRow) this.forceClose();
    else
      this.dialog?.nativeElement
        .querySelector<HTMLButtonElement>('.maintenance-cancel-trigger')
        ?.focus();
  }
  update(cancel = false): void {
    const row = this.selected();
    if (
      !row ||
      this.busy() ||
      (cancel ? !this.cancelling() : this.decision() !== 'save' || !this.validUpdate())
    )
      return;
    const session = this.session;
    this.busy.set(true);
    this.error.set('');
    this.listVersion++;
    this.loading.set(false);
    this.http
      .patch<MaintenanceRequest>(
        `${this.api}/${row.id}`,
        {
          status: cancel ? 'cancelled' : this.editStatus,
          note: cancel ? 'Cancelled by tenant.' : this.ownerNote.trim(),
          expectedVersion: row.version,
        },
        { headers: this.headers() },
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          if (session === this.session) {
            this.busy.set(false);
            this.decision.set(null);
            this.cancelling.set(false);
            this.merge(updated);
            this.forceClose();
            this.success.set(
              cancel
                ? 'Maintenance request cancelled. Its history has been kept.'
                : 'Maintenance request updated. The tenant can view your response.',
            );
          }
        },
        error: (error) => {
          if (session === this.session) {
            this.busy.set(false);
            this.decision.set(null);
            this.cancelling.set(cancel);
            this.error.set(
              error.error?.message ?? 'Could not save the update. Your response has been kept.',
            );
            if (error.status === 409) this.load(true);
          }
        },
      });
  }
  private merge(row: MaintenanceRequest): void {
    const next = this.normalize(row);
    this.requests.update((rows) => [next, ...rows.filter((item) => Number(item.id) !== next.id)]);
    this.recordsChanged.emit(this.requests());
  }
  close(): void {
    if (this.busy()) return;
    if (this.hasDraft()) {
      this.reloadAfterDiscard.set(false);
      this.decision.set('discard');
      return;
    }
    this.forceClose();
  }
  reloadDetails(): void {
    if (this.busy() || !this.selected()) return;
    if (this.hasDraft()) {
      this.reloadAfterDiscard.set(true);
      this.decision.set('discard');
      return;
    }
    this.openRequest(this.selected()!.id, false, this.reviewing());
  }
  confirmDecision(): void {
    if (this.decision() === 'save') {
      this.update();
      return;
    }
    if (this.decision() === 'discard') {
      const reload = this.reloadAfterDiscard(),
        id = this.selected()?.id;
      this.decision.set(null);
      this.reloadAfterDiscard.set(false);
      if (reload && id) this.openRequest(id, false, this.reviewing());
      else this.forceClose();
    }
  }
  private forceClose(): void {
    this.reviewing.set(false);
    this.cancelFromRow = false;
    this.photoVersion++;
    this.photos.set([]);
    this.readingPhotos.set(false);
    this.photoError.set('');
    this.detailVersion++;
    this.dialog?.nativeElement.close?.();
    this.mode.set(null);
    this.selected.set(null);
    this.ownerNote = '';
    this.decision.set(null);
    this.cancelling.set(false);
    this.reloadAfterDiscard.set(false);
    if (this.trigger?.isConnected) this.trigger.focus();
  }
  onDialogCancel(event: Event): void {
    event.preventDefault();
    if (this.cancelling()) this.cancelling.set(false);
    else this.close();
  }
  backdrop(event: MouseEvent): void {
    const dialog = this.dialog?.nativeElement;
    if (event.target !== dialog || !dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    )
      this.close();
  }
  @HostListener('window:beforeunload', ['$event']) protectDraft(event: BeforeUnloadEvent): void {
    if (this.hasDraft()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
}
