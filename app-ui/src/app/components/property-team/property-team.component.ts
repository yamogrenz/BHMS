import { MessageQuoteComponent } from '../shared/message-actions/message-quote.component';
import { MessageActionsComponent } from '../shared/message-actions/message-actions.component';
import { MessageRevision, applyMessageRevision } from '../../services/message-revision';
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
import { LeaseCreateComponent } from '../dashboard/leases/lease-create/lease-create.component';
import type { LeaseRecord } from '../dashboard/leases/lease-records';
import { RoomPhotosComponent } from '../dashboard/shared/room-photos/room-photos.component';
import { roomCapacityState } from '../../services/room-capacity';
import { BrandLogoComponent } from '../brand-logo/brand-logo.component';
import { accountRole } from '../../account-role';

interface Property { id: number; name: string; owner_name: string; relationship: string; permissions: string[]; expires_at?: string; }
interface RecordRow { [key: string]: any; id: number; }
interface TeamMessage extends MessageRevision { mine: boolean; sender_name: string; sender_role: string; created_at: string; }
interface TeamActivity {
  id: number | string;
  action: string;
  actor_name: string | null;
  created_at: string;
  record_reference?: string | null;
  subject_name?: string | null;
  invited_email?: string | null;
  details?: {
    permissions?: string[];
    expiresAt?: string | null;
    visibility?: string;
    fromStatus?: string;
    toStatus?: string;
    invitationId?: string;
    leaseId?: number | string;
  } | null;
}
interface Team { members: RecordRow[]; invitations: RecordRow[]; events: TeamActivity[]; }
import { VisitScheduleComponent } from '../dashboard/visits/visit-schedule.component';

const PERMISSION_GROUPS = [
  { label: 'Rooms', keys: ['rooms', 'edit_rooms', 'edit_rooms_full'] },
  { label: 'Bookings', keys: ['bookings', 'review_bookings'] },
  { label: 'Visits', keys: ['visits', 'manage_visits'] },
  { label: 'Maintenance', keys: ['maintenance', 'manage_maintenance'] },
  { label: 'Leases & payments', keys: ['leases', 'create_leases', 'payments'] },
  { label: 'Messages & reviews', keys: ['messages', 'reviews'] },
];
const GROUPED_PERMISSIONS = new Set(PERMISSION_GROUPS.flatMap(group => group.keys));

@Component({
  selector: 'app-property-team', standalone: true,
  imports: [BrandLogoComponent, LeaseCreateComponent, RoomEditFieldsComponent, RoomPhotosComponent, VisitScheduleComponent, MessageActionsComponent, MessageQuoteComponent, StaffReviewsComponent, CommonModule, FormsModule, RouterLink, LoadingSkeletonComponent, ActionConfirmationComponent, SupportComponent],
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
  readonly signOutOpen = signal(false);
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
  threads: RecordRow[] = [];
  contacts: RecordRow[] = [];
  threadId = 0;
  contactId = 0;
  messages: TeamMessage[] = [];
  readonly replyTargetId = signal<number | null>(null);
  @ViewChild('teamComposer') private teamComposer?: ElementRef<HTMLTextAreaElement>;
  get replyTarget() { return this.messages.find(message => Number(message.id) === this.replyTargetId() && !message.unsent_at); }
  replyTo(message: MessageRevision): void {
    this.replyTargetId.set(Number(message.id));
    this.teamComposer?.nativeElement.focus();
  }
  older = false;
  message = '';
  mode = '';
  selected: RecordRow | null = null;
  email = '';
  expiresAt = '';
  selectedPermissions: string[] = [];
  authorized = false;
  description = '';
  isPublic = true;
  reason = '';
  decision = '';
  maintenanceStatus = 'in_progress';
  photos: RecordRow[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private destroyed = false;
  invitationToken = '';
  private readonly dependencies: Record<string, string> = { edit_rooms: 'rooms', edit_rooms_full: 'rooms', review_bookings: 'bookings', manage_visits: 'visits', manage_maintenance: 'maintenance', create_leases: 'leases' };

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
  get recordSection() { return !['team', 'overview', 'messages', 'reviews'].includes(this.section); }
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
  confirmSignOut(): void {
    if (!this.signOutOpen()) return;
    this.signOutOpen.set(false);
    void this.session.logout().catch(() => { /* The shared sign-out screen offers retry. */ });
  }
  get sections() {
    if (!this.property) return [];
    if (this.tenant) return ['messages'];
    if (this.owner) return ['team', 'messages'];
    return [
      'overview',
      ...['rooms', 'bookings', 'visits', 'maintenance', 'leases', 'payments', 'messages', 'reviews'].filter(section => this.can(section)),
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
        await this.refresh();
      }
    } catch (error) { this.fail(error); }
    finally { this.loading.set(false); }
  }
  async chooseProperty() {
    this.closeAccess();
    this.generation++; this.page = 1; this.threadId = 0; this.replyTargetId.set(null); this.messages = []; this.records = [];
    this.overview = null; this.filtered = false;
    this.section = this.sections[0] || 'rooms';
    void this.router.navigate([], { relativeTo: this.route, queryParams: { property: this.propertyId }, queryParamsHandling: 'merge', replaceUrl: true });
    await this.load();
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
        this.records = []; this.messages = []; this.threads = []; this.team = { members: [], invitations: [], events: [] };
        this.overview = null; this.filtered = false; this.page = 1; this.threadId = 0;
        this.propertyId = this.defaultPropertyId();
        this.section = this.sections[0] || 'rooms';
      }
      if (!this.sections.includes(this.section)) { this.section = this.sections[0] || 'rooms'; this.filtered = false; this.page = 1; }
      await this.refresh();
    } catch (error) { if (!this.destroyed) this.fail(error); }
    finally { this.polling.set(false); this.cdr.markForCheck(); }
  }
  async chooseSection(section: string, filtered = false) {
    if (!this.sections.includes(section)) return;
    this.filtered = filtered;
    this.generation++; this.section = section; this.page = 1; this.threadId = 0; this.replyTargetId.set(null); this.messages = []; this.records = []; await this.load();
  }
  async load() { this.loading.set(true); try { await this.refresh(); } finally { this.loading.set(false); } }
  async refresh() {
    if (!this.propertyId || !this.property || this.section === 'reviews') return;
    const version = ++this.generation, pid = this.propertyId, section = this.section;
    try {
      if (section === 'overview') {
        const data = await this.request<Record<string, number>>('GET', `/${pid}/overview`);
        if (version === this.generation && !this.destroyed) this.overview = data;
      } else if (section === 'team') {
        const data = await this.request<Team>('GET', `/${pid}/team`); if (version === this.generation && !this.destroyed) this.team = data;
      } else if (section === 'messages') {
        const data = await this.request<RecordRow[]>('GET', `/${pid}/threads`);
        if (version !== this.generation || this.destroyed) return;
        this.threads = data;
        if (this.threadId) await this.readMessages(false, version);
      } else {
        const data = await this.request<{ records: RecordRow[]; hasMore: boolean }>('GET', `/${pid}/records/${section}?page=${this.page}${this.filtered ? '&filter=overview' : ''}`);
        if (version === this.generation && !this.destroyed) { this.records = data.records; this.hasMore = data.hasMore; }
      }
    } catch (error) {
      if (version !== this.generation || this.destroyed) return;
      if (section === 'overview') this.overview = null;
      // A revoked grant must also remove cached property data from the screen.
      if ((error as any)?.status === 403 || (error as any)?.status === 404) {
        this.records = []; this.messages = []; this.threads = []; this.team = { members: [], invitations: [], events: [] };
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
    this.notice.set(''); this.mode = mode; this.selected = row; this.reason = ''; this.authorized = false; this.decision = ''; this.photos = [];
    this.email = row?.['email'] || ''; this.selectedPermissions = [...(row?.['permissions'] || ['rooms', 'bookings', 'visits', 'maintenance', 'messages'])];
    this.expiresAt = row?.['expires_at'] ? new Date(row['expires_at']).toISOString().slice(0, 10) : '';
    this.description = row?.['description'] || ''; this.isPublic = row?.['is_public'] !== false;
    this.maintenanceStatus = row?.['status'] === 'in_progress' ? 'resolved' : 'in_progress';
    setTimeout(() => { if (!this.destroyed && this.mode) this.dialog?.nativeElement.showModal(); });
  }
  selectedActivity: TeamActivity | null = null;

  openActivity(activity: TeamActivity): void {
    if (!this.owner) return;
    this.selectedActivity = activity;
    this.open('activity');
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
      this.flash('Room listing updated.');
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
    this.fullRoomEditor.reset();
    this.editPhotoUrls.set([]);
    this.dialog?.nativeElement.close();
    this.selectedActivity = null;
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
    if (!this.authorized || !this.selectedPermissions.length) return;
    const payload = { email: this.email, permissions: this.selectedPermissions, expiresAt: this.expiresAt ? this.expiresAt + 'T23:59:59+08:00' : null, revoke: false };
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
      this.threadId = 0;
      this.replyTargetId.set(null);
      this.messages = [];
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
    await this.mutate(this.section === 'bookings' ? 'POST' : 'PATCH', `/${this.propertyId}/${this.section}/${row.id}${this.section === 'bookings' ? '/review' : ''}`, { status: this.decision, declineReason: this.reason });
  }
  async showPhotos() {
    if (!this.selected) return;
    try { const data = await this.request<{ photos: string[] }>('GET', `/${this.propertyId}/maintenance/${this.selected.id}/photos`); if (this.mode) this.photos = data.photos.map((url, index) => ({ id: index, data_url: url })); }
    catch (error) { this.fail(error); }
  }
  async startThread() {
    if (this.tenant) {
      this.busy.set(true);
      try { const row = await this.request<{ id: number }>('POST', `/${this.propertyId}/threads`, {}); this.threadId = row.id; this.replyTargetId.set(null); await this.refresh(); }
      catch (error) { this.fail(error); } finally { this.busy.set(false); }
    } else {
      try { this.contacts = await this.request<RecordRow[]>('GET', `/${this.propertyId}/contacts`); this.contactId = this.contacts[0]?.id || 0; this.open('conversation'); }
      catch (error) { this.fail(error); }
    }
  }
  async createThread() {
    this.busy.set(true);
    try {
      const row = await this.request<{ id: number }>('POST', `/${this.propertyId}/threads`, { tenantId: Number(this.contactId) });
      this.threadId = row.id; this.replyTargetId.set(null); this.messages = []; this.busy.set(false); this.close(); await this.refresh();
    } catch (error) { this.fail(error); } finally { this.busy.set(false); }
  }
  async selectThread(id: number) { this.threadId = id; this.replyTargetId.set(null); this.messages = []; await this.load(); }
  async readMessages(earlier = false, version = this.generation) {
    const tid = this.threadId, pid = this.propertyId;
    const firstId = this.messages[0]?.id;
    const page = firstId ? '?' + (earlier ? 'before=' : 'loadedFrom=') + firstId : '';
    const result = await this.request<{ messages: TeamMessage[]; hasMore: boolean; changes?: MessageRevision[] }>('GET', '/' + pid + '/threads/' + tid + page);
    if (version !== this.generation || this.destroyed || this.threadId !== tid || this.propertyId !== pid) return;
    if (earlier) this.messages = [...result.messages, ...this.messages];
    else {
      const previous = new Map(this.messages.map(message => [Number(message.id), message]));
      const fresh = result.messages.map(message => {
        const old = previous.get(Number(message.id));
        return old && (old.message_revision ?? 0) > (message.message_revision ?? 0) ? old : message;
      });
      const firstFresh = Number(fresh[0]?.id);
      const earlierMessages = this.messages.filter(message => Number(message.id) < firstFresh);
      const changes = new Map((result.changes ?? []).map(message => [Number(message.id), message]));
      this.messages = [...earlierMessages.map(message => {
        const change = changes.get(Number(message.id));
        return change ? applyMessageRevision(message, change) : message;
      }), ...fresh];
    }
    if (earlier || this.messages.length <= 50) this.older = result.hasMore;
  }
  onMessageRevised(update: MessageRevision): void {
    this.messages = this.messages.map(message =>
      Number(message.id) === Number(update.id) ? applyMessageRevision(message, update) : message);
  }
  async loadOlder() { try { await this.readMessages(true); } catch (error) { this.fail(error); } }
  async send() {
    if (this.busy() || !this.message.trim()) return;
    this.busy.set(true);
    const replyToId = this.replyTarget?.id;
    try {
      await this.request('POST', '/' + this.propertyId + '/threads/' + this.threadId + '/messages', {
        body: this.message, ...(replyToId ? { replyToId } : {}),
      });
      this.message = '';
      this.replyTargetId.set(null);
      await this.refresh();
    }
    catch (error) { this.fail(error); } finally { this.busy.set(false); }
  }
}
