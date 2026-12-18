import { DashboardToolbarComponent } from '../dashboard-toolbar/dashboard-toolbar.component';
import { TeamInboxComponent } from './team-inbox.component';
import { StaffReviewsComponent } from '../reviews/staff-reviews.component';
import { BACKGROUND_REFRESH } from '../../services/background-refresh';
import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, ElementRef, HostListener, Injector, OnDestroy, OnInit, ViewChild, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders, HttpContext } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';

import { ActionConfirmationComponent } from '../dashboard/shared/action-confirmation/action-confirmation.component';
import { SupportComponent } from '../dashboard/support/support.component';
import { RoomEditFieldsComponent } from '../dashboard/rooms/room-edit-fields/room-edit-fields.component';
import { TeamRoomEdit } from './team-room-edit';
import type { Room } from '../dashboard/rooms/room';
import { BookingRentSchedule, BookingRentScheduleComponent, BookingRentSummaryComponent } from '../dashboard/bookings/booking-rent-schedule.component';
import { LeaseCreateComponent } from '../dashboard/leases/lease-create/lease-create.component';
import type { LeaseRecord } from '../dashboard/leases/lease-records';
import { RoomPhotosComponent } from '../dashboard/shared/room-photos/room-photos.component';
import { roomCapacityState } from '../../services/room-capacity';
import { ReportsComponent } from '../dashboard/reports/reports.component';
import { ManagementToolsComponent } from './management-tools.component';
import { BrandLogoComponent } from '../brand-logo/brand-logo.component';
import { accountRole } from '../../account-role';

interface Property { id: number; name: string; owner_name: string; relationship: string; permissions: string[]; expires_at?: string; }
interface RecordRow { [key: string]: any; id: number; }
import { activityFields, visitTime, type ActivityRecord, type ActivityField } from './activity-fields';
import { TeamActivityComponent, type TeamActivity } from './team-activity.component';
interface Team { members: RecordRow[]; invitations: RecordRow[]; events: TeamActivity[]; eventCount?: number; }
import { VisitScheduleComponent } from '../dashboard/visits/visit-schedule.component';

const PERMISSION_GROUPS = [
  { label: 'Rooms', keys: ['rooms', 'edit_rooms', 'edit_rooms_full'] },
  { label: 'Bookings', keys: ['bookings', 'review_bookings'] },
  { label: 'Visits', keys: ['visits', 'manage_visits'] },
  { label: 'Maintenance', keys: ['maintenance', 'manage_maintenance'] },
  { label: 'Leases & payments', keys: ['leases', 'create_leases', 'payments'] },
  { label: 'Messages & reviews', keys: ['messages', 'reply_messages', 'reviews'] },
];
const GROUPED_PERMISSIONS = new Set(PERMISSION_GROUPS.flatMap(group => group.keys));

@Component({
  selector: 'app-property-team', standalone: true,
  imports: [BookingRentScheduleComponent, BookingRentSummaryComponent, ReportsComponent, TeamActivityComponent, DashboardToolbarComponent, ManagementToolsComponent, BrandLogoComponent, LeaseCreateComponent, RoomEditFieldsComponent, RoomPhotosComponent, VisitScheduleComponent, TeamInboxComponent, StaffReviewsComponent, CommonModule, FormsModule, RouterLink, LoadingSkeletonComponent, ActionConfirmationComponent, SupportComponent],
  templateUrl: './property-team.component.html', styleUrls: ['./property-team.component.css', './property-team-layout.css'],
})
export class PropertyTeamComponent implements OnInit, OnDestroy {
  readonly session = inject(AuthSessionService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly queryParams = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly accessPanel = viewChild<ElementRef<HTMLDetailsElement>>('accessPanel');
  private readonly injector = inject(Injector);
  private readonly roomDescription = viewChild<ElementRef<HTMLTextAreaElement>>('roomDescription');
  private readonly editPhotoViewer = viewChild<RoomPhotosComponent>('editPhotoViewer');
  readonly editPhotoUrls = signal<readonly string[]>([]);
  readonly fullRoomEditor = new TeamRoomEdit(() => this.session.token(), (photos, _label, _kind, index, event) => {
    event.stopPropagation();
    const opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.editPhotoUrls.set(photos);
    afterNextRender(() => {
      if (this.editPhotoUrls() === photos) this.editPhotoViewer()?.openAt(index, event, opener);
    }, { injector: this.injector });
  });
  readonly leaseEditor = viewChild(LeaseCreateComponent);
  readonly editingRoom = signal(false);
  readonly roomConfirmation = signal<'save' | 'discard' | null>(null);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly visitSchedule = viewChild(VisitScheduleComponent);
  @ViewChild('dialog') dialog?: ElementRef<HTMLDialogElement>;
  readonly loading = signal(false);
  readonly propertiesLoaded = signal(false);
  readonly busy = signal(false);
  readonly notice = signal('');
  readonly noticeError = signal(false);
  readonly polling = signal(false);
  private readonly reviewsPanel = viewChild(StaffReviewsComponent);
  private readonly tabSnapshot = signal<{
    propertyId: number; through: string; counts: Record<string, number>;
  } | null>(null);
  private countVersion = 0;
  private loadVersion = 0;

  tabCount(section: string): number {
    const snapshot = this.tabSnapshot();
    if (!snapshot || snapshot.propertyId !== this.propertyId || !this.managingProperty) return 0;
    if (section === 'overview') {
      return Object.entries(snapshot.counts).reduce((sum, [key, n]) => sum + (this.can(key) ? n : 0), 0);
    }
    return this.can(section) ? snapshot.counts[section] ?? 0 : 0;
  }

  private async refreshTabCounts() {
    const propertyId = this.propertyId, version = ++this.countVersion;
    if (this.tabSnapshot()?.propertyId !== propertyId || !this.managingProperty) this.tabSnapshot.set(null);
    if (!this.managingProperty) return;
    try {
      const snapshot = await this.request<{ through: string; counts: Record<string, number> }>(
        'GET', '/' + propertyId + '/tab-counts');
      if (!this.destroyed && version === this.countVersion && propertyId === this.propertyId) {
        this.tabSnapshot.set({ ...snapshot, propertyId });
      }
    } catch {
      // The next workspace poll retries without blocking the record list.
    }
  }

  async markTabSeen(section: string) {
    const snapshot = this.tabSnapshot();
    if (!snapshot || !this.tabCount(section) || section === 'overview' || section !== this.section ||
        this.filtered || this.supportOpen || document.hidden || this.destroyed) return;
    try {
      await this.request('POST', '/' + snapshot.propertyId + '/tab-counts/seen', {
        section, through: snapshot.through,
      });
      this.tabSnapshot.update(current => current && current.propertyId === snapshot.propertyId &&
        current.through === snapshot.through
        ? { ...current, counts: { ...current.counts, [section]: 0 } } : current);
    } catch {
      // Keep the badge if the server could not save the read position.
    }
  }
  properties: Property[] = [];
  invitations: RecordRow[] = [];
  capabilities: Record<string, string> = {};
  propertyId = 0;
  section = 'team';
  team: Team = { members: [], invitations: [], events: [] };
  records: RecordRow[] = [];
  readonly queueLabels: Record<string, string> = {
    visits: 'Today’s confirmed visits',
    bookings: 'Pending booking requests',
    maintenance: 'Open maintenance requests',
  };
  readonly queueKeys = Object.keys(this.queueLabels);
  overview: Record<string, number> | null = null;
  filtered = false;
  page = 1;
  hasMore = false;
  mode = '';
  selected: RecordRow | null = null;
  email = '';
  expiresAt = '';
  selectedPermissions: string[] = [];
  fullAccess = false;
  ownerPassword = '';
  showOwnerPassword = false;
  get fullManager() { return this.managingProperty && this.can('full_management'); }

  setAccessLevel(full: boolean) {
    this.fullAccess = full;
    this.authorized = false;
    this.ownerPassword = '';
    this.showOwnerPassword = false;
  }

  addRoom() {
    if (!this.fullManager) return;
    this.open('record', { id: 0, boarding_house_id: this.propertyId, room_number: '', room_type: 'single',
      monthly_rate: '', deposit_months: 0, capacity: 1, status: 'available', is_public: false });
    this.startRoomEdit();
  }

  async managementSaved(message: string) {
    this.close();
    this.flash(message);
    if (this.section === 'overview') await this.poll();
    else await this.refresh();
  }
  authorized = false;
  description = '';
  isPublic = true;
  reason = '';
  readonly bookingSchedule = new BookingRentSchedule();
  decision = '';
  maintenanceStatus = 'in_progress';
  photos: RecordRow[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private destroyed = false;
  invitationToken = '';
  private readonly dependencies: Record<string, string> = { edit_rooms: 'rooms', edit_rooms_full: 'rooms', review_bookings: 'bookings', manage_visits: 'visits', manage_maintenance: 'maintenance', create_leases: 'leases', reply_messages: 'messages' };

  get property() { return this.properties.find(p => Number(p.id) === Number(this.propertyId)); }
  get owner() { return this.property?.relationship === 'owner'; }
  get managerAccount() {
    const user = this.session.user();
    return !!user && accountRole(user) === 'manager';
  }
  get canEditRoom() { return this.mode === 'record' && this.section === 'rooms' && (this.can('edit_rooms') || this.can('edit_rooms_full')); }
  get roomChanges(): string[] {
    if (!this.editingRoom() || !this.selected) return [];
    if (this.fullRoomEditor.room) return this.fullRoomEditor.changes;
    const changes: string[] = [];
    if (this.description.trim() !== (this.selected['description'] ?? '').trim()) changes.push('Description updated');
    if (this.isPublic !== (this.selected['is_public'] !== false)) {
      changes.push(this.isPublic ? 'Listing set to public' : 'Listing hidden from public browsing');
    }
    return changes;
  }
  get managingProperty() { return this.property?.relationship === 'manager'; }
  get canCreateLease() {
    return this.managingProperty && this.section === 'leases' && !this.supportOpen && this.can('create_leases');
  }
  get recordSection() { return !['team', 'overview', 'messages', 'reviews', 'reports'].includes(this.section); }
  get supportOpen() {
    return this.managerAccount && !this.session.ownerOnboarding() && this.queryParams().get('tab') === 'support';
  }
  @HostListener('document:click', ['$event'])
  dismissAccessOnOutsideClick(event: MouseEvent): void {
    const panel = this.accessPanel()?.nativeElement;
    if (panel?.open && !event.composedPath().includes(panel)) panel.open = false;
  }
  closeAccess(): void {
    const panel = this.accessPanel()?.nativeElement;
    if (panel) panel.open = false;
  }
  openWorkspaceFeature(destination: string): void {
    if (destination === 'support' && this.managerAccount && !this.session.ownerOnboarding()) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { tab: 'support' }, queryParamsHandling: 'merge' });
      return;
    }
    if (!this.managingProperty || this.supportOpen) return;
    if (destination === 'access') {
      // Open after the dialog click has finished bubbling to the outside-click handler.
      afterNextRender(() => {
        const panel = this.accessPanel()?.nativeElement;
        if (!panel) return;
        panel.open = true;
        panel.querySelector('summary')?.focus();
      }, { injector: this.injector });
      return;
    }
    if (this.sections.includes(destination)) void this.chooseSection(destination);
  }
  confirmSignOut(): void {
    void this.session.logout().catch(() => { /* The shared sign-out screen offers retry. */ });
  }
  get sections() {
    if (!this.property) return [];
    if (this.tenant) return ['messages'];
    if (this.owner) return ['team', 'messages'];
    return [
      'overview',
      ...['rooms', 'bookings', 'visits', 'maintenance', 'leases', 'payments', 'messages', 'reviews'].filter(section => this.can(section)),
      ...(this.fullManager ? ['reports'] : []),
    ];
  }
  get permissionGroups() {
    const extra = Object.keys(this.capabilities).filter(key => !GROUPED_PERMISSIONS.has(key));
    return [...PERMISSION_GROUPS, { label: 'Other permissions', keys: extra }]
      .map(group => ({ label: group.label, keys: group.keys.filter(key => Object.hasOwn(this.capabilities, key)) }))
      .filter(group => group.keys.length > 0);
  }
  get tenant() { return this.session.user()?.role === 'tenant'; }
  can(permission: string) { return !!this.property?.permissions.includes(permission); }
  label(value: string) { return value.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()); }
  roomAvailability(row: RecordRow): string {
    const { total, available } = roomCapacityState({
      capacity: row['capacity'],
      available_slots: row['available_slots'],
      leased_occupants: row['leased_occupants'],
    });
    if (row['room_type'] === 'transient') return total === null ? 'Whole room' : `Up to ${total} ${total === 1 ? 'guest' : 'guests'}`;
    if (available === null || total === null) return 'Availability updating';
    if (row['whole_room_capacity']) {
      return `Entire room · Up to ${row['whole_room_capacity']} · ${available ? 'Available' : 'Full'}`;
    }
    return `${available} of ${total} slots available`;
  }
  money(value: unknown) { return Number(value || 0).toLocaleString('en-PH', { style: 'currency', currency: 'PHP' }); }
  date(value: unknown) { return value ? new Date(String(value)).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : 'No expiry'; }
  private request<T>(method: string, path: string, body?: unknown) {
    return firstValueFrom(this.http.request<T>(method, 'http://localhost:5000/api/property-team' + path, {
      context:new HttpContext().set(BACKGROUND_REFRESH,this.polling()),
      headers: new HttpHeaders({ Authorization: 'Bearer ' + this.session.token() }), body,
    }));
  }
  async ngOnInit() {
    const match = /^#invitation=([A-Za-z0-9_-]{43})$/.exec(location.hash);
    try {
      if (match) { sessionStorage.setItem('kalirent_manager_invitation', match[1]); history.replaceState(null, '', location.pathname + location.search); }
      this.invitationToken = sessionStorage.getItem('kalirent_manager_invitation') || '';
    } catch { this.invitationToken = match?.[1] || ''; }
    if (this.invitationToken) {
      await this.router.navigateByUrl('/manager-invitation#invitation=' + this.invitationToken, { replaceUrl: true });
      return;
    }
    if (this.session.isAuthenticated()) await this.initialize();
    if (this.destroyed) return;
    this.timer = setInterval(() => {
      if (this.session.isAuthenticated() && !document.hidden && !this.busy() && !this.loading() && !this.polling() && !this.mode) void this.poll();
    }, 15000);
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.generation++;
    clearInterval(this.timer);
    clearTimeout(this.noticeTimer);
    const dialog = this.dialog?.nativeElement;
    if (dialog?.open) dialog.close();
  }
  private defaultPropertyId(): number {
    const relationship = this.managerAccount ? 'manager' : 'owner';
    return this.properties.find(property => property.relationship === relationship)?.id ?? this.properties[0]?.id ?? 0;
  }
  async initialize(desired = Number(this.route.snapshot.queryParamMap.get('property'))) {
    this.loading.set(true);
    try {
      if (!this.tenant) {
        [this.capabilities, this.invitations] = await Promise.all([
          this.request<Record<string, string>>('GET', '/capabilities'), this.request<RecordRow[]>('GET', '/invitations/pending'),
        ]);
      }
      if (!this.session.ownerOnboarding()) {
        this.properties = await this.request<Property[]>('GET', '/properties');
        this.propertiesLoaded.set(true);
        this.propertyId = this.properties.find(p => Number(p.id) === desired)?.id ?? this.defaultPropertyId();
        this.section = this.sections[0] || 'rooms';
        await Promise.all([this.refresh(), this.refreshTabCounts()]);
      }
    } catch (error) { this.fail(error); }
    finally { this.loading.set(false); }
  }
  async chooseProperty() {
    this.closeAccess();
    this.team = { members: [], invitations: [], events: [] };
    this.generation++; this.page = 1; this.records = [];
    this.overview = null; this.filtered = false;
    this.section = this.sections[0] || 'rooms';
    void this.router.navigate([], { relativeTo: this.route, queryParams: { property: this.propertyId }, queryParamsHandling: 'merge', replaceUrl: true });
    await Promise.all([this.load(), this.refreshTabCounts()]);
  }
  async poll() {
    this.polling.set(true);
    const version = this.generation;
    try {
      const invitations = this.tenant ? [] : await this.request<RecordRow[]>('GET', '/invitations/pending');
      const properties = this.session.ownerOnboarding() ? [] : await this.request<Property[]>('GET', '/properties');
      if (this.destroyed || version !== this.generation || this.mode || this.busy()) return;
      this.invitations = invitations; this.properties = properties;
      this.propertiesLoaded.set(true);
      if (!this.property) {
        this.records = []; this.team = { members: [], invitations: [], events: [] };
        this.overview = null; this.filtered = false; this.page = 1;
        this.propertyId = this.defaultPropertyId();
        this.section = this.sections[0] || 'rooms';
      }
      if (!this.sections.includes(this.section)) { this.section = this.sections[0] || 'rooms'; this.filtered = false; this.page = 1; }
      await Promise.all([this.refresh(), this.refreshTabCounts()]);
    } catch (error) { if (!this.destroyed) this.fail(error); }
    finally { this.polling.set(false); this.cdr.markForCheck(); }
  }
  async chooseSection(section: string, filtered = false) {
    if (!this.sections.includes(section)) return;
    if (section === 'reviews' && this.section === section && this.reviewsPanel()) {
      const version = ++this.generation;
      await this.refreshTabCounts();
      if (this.destroyed || version !== this.generation) return;
      this.reviewsPanel()?.changePage(1);
      this.reviewsPanel()?.reload();
      return;
    }
    this.filtered = filtered;
    this.generation++; this.section = section; this.page = 1; this.records = []; await this.load(true);
  }
  async load(opened = false) {
    const version = ++this.loadVersion;
    this.loading.set(true);
    try {
      // Include arrivals since the last poll, but never clear a record newer than this list.
      if (opened && this.managingProperty && !this.filtered && this.section !== 'overview') {
        await this.refreshTabCounts();
        if (this.destroyed || version !== this.loadVersion) return;
      }
      await this.refresh(opened);
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }
  async refresh(opened = false) {
    if (!this.propertyId || !this.property || this.section === 'reports' || this.section === 'reviews' || this.section === 'messages') return;
    const version = ++this.generation, pid = this.propertyId, section = this.section;
    try {
      if (section === 'overview') {
        const data = await this.request<Record<string, number>>('GET', `/${pid}/overview`);
        if (version === this.generation && !this.destroyed) this.overview = data;
      } else if (section === 'team') {
        const data = await this.request<Team>('GET', `/${pid}/team`); if (version === this.generation && !this.destroyed) this.team = data;

      } else {
        const data = await this.request<{ records: RecordRow[]; hasMore: boolean }>('GET', `/${pid}/records/${section}?page=${this.page}${this.filtered ? '&filter=overview' : ''}`);
        if (version === this.generation && !this.destroyed) { this.records = data.records; this.hasMore = data.hasMore; }
      }
      if (opened && version === this.generation) void this.markTabSeen(section);
    } catch (error) {
      if (version !== this.generation || this.destroyed) return;
      if (section === 'overview') this.overview = null;
      // A revoked grant must also remove cached property data from the screen.
      if ((error as any)?.status === 403 || (error as any)?.status === 404) {
        this.records = []; this.team = { members: [], invitations: [], events: [] };
        this.propertyId = 0; this.properties = await this.request<Property[]>('GET', '/properties').catch(() => []);
      }
      this.fail(error);
    } finally { if (!this.destroyed) this.cdr.markForCheck(); }
  }
  async changePage(delta: number) { this.page += delta; await this.load(); }
  flash(message: string, error = false) {
    if (this.destroyed) return;
    this.noticeError.set(error); this.notice.set(message); clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 10000);
  }
  fail(error: unknown) { this.flash((error as any)?.error?.message || 'Could not complete this action. Please try again.', true); }
  open(mode: string, row: RecordRow | null = null) {
    this.bookingSchedule.reset(mode === 'record' && this.section === 'bookings' && row ? [row] : []);
    this.notice.set(''); this.mode = mode; this.selected = row; this.reason = ''; this.authorized = false; this.decision = ''; this.photos = [];
    this.email = row?.['email'] || ''; this.selectedPermissions = [...(row?.['permissions'] || ['rooms', 'bookings', 'visits', 'maintenance', 'messages'])];
    this.setAccessLevel(this.selectedPermissions.includes('full_management'));
    this.selectedPermissions = this.selectedPermissions.filter(key => key !== 'full_management');
    this.expiresAt = row?.['expires_at'] ? new Date(row['expires_at']).toISOString().slice(0, 10) : '';
    this.description = row?.['description'] || ''; this.isPublic = row?.['is_public'] !== false;
    this.maintenanceStatus = row?.['status'] === 'in_progress' ? 'resolved' : 'in_progress';
    setTimeout(() => { if (!this.destroyed && this.mode) this.dialog?.nativeElement.showModal(); });
  }
  selectedActivity: TeamActivity | null = null;
  readonly activityVisitTime = visitTime;
  readonly activityState = signal<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle');
  activityFields: ActivityField[] = [];
  activityStatus = '';

  async loadActivity(activity: TeamActivity): Promise<void> {
    const property = this.propertyId;
    this.activityFields = [];
    this.activityStatus = '';
    if (!/^(visit_|booking_|lease_|maintenance_|room_|review_|team_message_|property_updated|utility_bill_created|payment_)/.test(activity.action)) {
      this.activityState.set('idle');
      return;
    }
    this.activityState.set('loading');
    const current = () => !this.destroyed && this.selectedActivity === activity && property === this.propertyId && this.owner;
    try {
      const { record } = await this.request<{ record: ActivityRecord | null }>('GET',
        '/' + property + '/team/activity/' + activity.id);
      if (!current()) return;
      if (!record) { this.activityState.set('missing'); return; }
      this.activityFields = activityFields(record);
      this.activityStatus = record['status'] ? this.label(String(record['status'])) : '';
      this.activityState.set('ready');
    } catch {
      if (current()) this.activityState.set('error');
    }
  }

  readonly referenceCopy = signal<'idle' | 'copied' | 'manual'>('idle');

  async copyActivityUuid(activity: TeamActivity): Promise<void> {
    if (!this.owner || this.selectedActivity !== activity || !activity.record_uuid) return;
    try {
      await navigator.clipboard.writeText(activity.record_uuid);
      if (this.selectedActivity === activity) this.referenceCopy.set('copied');
    } catch {
      if (this.selectedActivity === activity) this.referenceCopy.set('manual');
    }
  }

  openActivity(activity: TeamActivity): void {
    if (!this.owner) return;
    this.referenceCopy.set('idle');
    this.selectedActivity = activity;
    this.open('activity');
    void this.loadActivity(activity);
  }
  async leaseCreated(lease: LeaseRecord): Promise<void> {
    if (lease.status !== 'pending_verification') {
      this.flash('Lease added. The tenant can view it in My leases.');
    } else if (lease.invitation?.delivery_status === 'sent') {
      this.flash('Lease saved as Pending verification. An invitation was sent to the tenant.');
    } else {
      this.flash('Lease saved as Pending verification. Ask the owner to resend the tenant invitation.', true);
    }
    this.page = 1;
    await this.refresh();
  }
  startRoomEdit(): void {
    if (!this.canEditRoom || !this.selected || this.busy()) return;
    if (this.can('edit_rooms_full')) this.fullRoomEditor.start(this.selected as unknown as Room);
    this.editingRoom.set(true);
    afterNextRender(() => {
      const firstField = this.fullRoomEditor.room
        ? this.dialog?.nativeElement.querySelector<HTMLInputElement>('[name=editRoomNumber]')
        : this.roomDescription()?.nativeElement;
      firstField?.focus();
    }, { injector: this.injector });
  }
  onDialogCancel(event: Event): void {
    event.preventDefault();
    if (this.mode === 'activity' || (this.mode === 'record' && this.section === 'rooms')) this.requestClose();
  }
  requestClose(): void {
    if (this.busy() || this.fullRoomEditor.readingRoomPhotos() || this.editPhotoViewer()?.enlarged()) return;
    if (this.roomChanges.length) this.roomConfirmation.set('discard');
    else this.close();
  }
  requestRoomSave(): void {
    if (this.canEditRoom && this.roomChanges.length && !this.busy() && !this.fullRoomEditor.readingRoomPhotos()) {
      if (this.fullRoomEditor.room) {
        const error = this.fullRoomEditor.validate();
        this.fullRoomEditor.error.set(error);
        if (error) return;
      }
      this.notice.set('');
      this.roomConfirmation.set('save');
    }
  }
  cancelRoomConfirmation(): void {
    if (this.busy()) return;
    this.roomConfirmation.set(null);
    this.notice.set('');
  }
  async confirmRoomEdit(): Promise<void> {
    const action = this.roomConfirmation();
    if (this.busy() || !action) return;
    if (action === 'discard') {
      this.close();
      return;
    }
    if (!this.canEditRoom || !this.selected || !this.roomChanges.length) return;
    this.notice.set('');
    if (this.fullRoomEditor.room) {
      this.busy.set(true);
      this.fullRoomEditor.savingRoom.set(true);
      try {
        await this.fullRoomEditor.save();
      } catch (error) {
        this.fail(error);
        return;
      } finally {
        this.busy.set(false);
        this.fullRoomEditor.savingRoom.set(false);
      }
      this.close();
      this.flash('Room saved.');
      await this.refresh();
      return;
    }
    await this.mutate('PATCH', `/${this.propertyId}/rooms/${this.selected.id}`, {
      description: this.description, isPublic: this.isPublic,
    });
  }
  close(): void {
    if (this.busy()) return;
    this.roomConfirmation.set(null);
    this.editingRoom.set(false);
    this.ownerPassword = '';
    this.showOwnerPassword = false;
    this.fullRoomEditor.reset();
    this.editPhotoUrls.set([]);
    this.dialog?.nativeElement.close();
    this.selectedActivity = null;
    this.activityFields = [];
    this.activityState.set('idle');
    this.mode = '';
    this.selected = null;
  }
  toggle(permission: string, checked: boolean) {
    const chosen = new Set(this.selectedPermissions);
    if (checked) { chosen.add(permission); if (this.dependencies[permission]) chosen.add(this.dependencies[permission]); }
    else { chosen.delete(permission); for (const [write, read] of Object.entries(this.dependencies)) if (read === permission) chosen.delete(write); }
    this.selectedPermissions = [...chosen];
  }
  async mutate(method: string, path: string, body?: unknown) {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      const result = await this.request<{ message?: string }>(method, path, body);
      this.busy.set(false); this.close(); this.flash(result.message || 'Changes saved.'); await this.refresh(); return true;
    } catch (error) { this.fail(error); return false; }
    finally { this.busy.set(false); }
  }
  async saveAccess() {
    if (!this.authorized || (this.fullAccess ? !this.ownerPassword : !this.selectedPermissions.length)) return;
    const payload = { email: this.email, ...(this.fullAccess
      ? { accessLevel: 'full', currentPassword: this.ownerPassword }
      : { permissions: this.selectedPermissions }), expiresAt: this.expiresAt ? this.expiresAt + 'T23:59:59+08:00' : null, revoke: false };
    this.ownerPassword = '';
    this.showOwnerPassword = false;
    await this.mutate(this.mode === 'invite' ? 'POST' : 'PATCH', `/${this.propertyId}/${this.mode === 'invite' ? 'invitations' : 'members/' + this.selected?.id}`, payload);
  }
  async prepareVerification(row: RecordRow) {
    const user = this.session.user();
    if (this.busy() || user?.role !== 'owner') return;
    this.busy.set(true);
    try {
      if (user.email_verified_at && user.account_type !== 'manager' &&
          ['draft', 'changes_requested'].includes(user.owner_application_status || '')) {
        await this.request('POST', '/invitations/prepare', { invitationId: row.id });
      }
      this.busy.set(false); this.close();
      await this.router.navigateByUrl('/owner-onboarding');
    } catch (error) { this.fail(error); } finally { this.busy.set(false); }
  }
  async acceptInvitation(row: RecordRow) {
    if (this.busy() || this.session.user()?.role !== 'owner' || this.session.ownerOnboarding()) return;
    this.busy.set(true);
    try {
      const result = await this.request<{ propertyId: number }>('POST', '/invitations/accept', { invitationId: row.id });
      this.invitationToken = ''; try { sessionStorage.removeItem('kalirent_manager_invitation'); } catch { /* Storage is optional. */ }
      this.busy.set(false);
      this.close();
      this.overview = null; this.filtered = false;
      this.page = 1;
      this.records = [];
      await this.initialize(result.propertyId);
      if (Number(this.property?.id) === Number(result.propertyId)) {
        this.flash('You now manage ' + this.property!.name + '.');
      }
    } catch (error) { this.fail(error); } finally { this.busy.set(false); }
  }
  async saveRecord() {
    const row = this.selected; if (!row) return;
    if (this.section === 'maintenance') await this.mutate('PATCH', `/${this.propertyId}/maintenance/${row.id}`, { status: this.maintenanceStatus, note: this.reason, expectedVersion: row['version'] });
  }
  async review() {
    const row = this.selected; if (!row || !this.decision) return;
    if (this.decision === 'rejected' && this.reason.trim().length < 5) return;
    if (this.decision === 'confirmed' && this.bookingSchedule.error()) return;
    await this.mutate(this.section === 'bookings' ? 'POST' : 'PATCH', `/${this.propertyId}/${this.section}/${row.id}${this.section === 'bookings' ? '/review' : ''}`, {
      status: this.decision, declineReason: this.reason,
      ...(this.decision === 'confirmed' ? this.bookingSchedule.payload() : {}),
    });
  }
  async showPhotos() {
    if (!this.selected) return;
    try { const data = await this.request<{ photos: string[] }>('GET', `/${this.propertyId}/maintenance/${this.selected.id}/photos`); if (this.mode) this.photos = data.photos.map((url, index) => ({ id: index, data_url: url })); }
    catch (error) { this.fail(error); }
  }
}
