import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import type { ManagerTutorialProperty } from '../shared/help-tutorials/manager-tutorial-guides';
import { HelpTutorialsComponent } from '../shared/help-tutorials/help-tutorials.component';
import { ActionConfirmationComponent } from '../dashboard/shared/action-confirmation/action-confirmation.component';
import { SupportComponent } from '../dashboard/support/support.component';
import { ConversationPopupComponent } from '../shared/conversation-popup/conversation-popup.component';
import { SupportService } from '../../services/support.service';
import { AccountPrivacyComponent } from '../shared/account-privacy/account-privacy.component';
import {
  AccountSecurityComponent,
  SecurityAction,
} from '../shared/account-security/account-security.component';
import { ProfileAvatarComponent } from '../shared/profile-avatar/profile-avatar.component';
import { backendUrl } from '../../services/backend-origin.interceptor';
import { ProfilePhotoEditorComponent } from '../shared/profile-photo-editor/profile-photo-editor.component';
import { AuthSessionService, ownerVerificationComplete } from '../../services/auth-session.service';
import { CommonModule } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  viewChild,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { VerificationHistoryDialogComponent } from '../../auth/owner-onboarding/verification-history-dialog.component';
import { Router } from '@angular/router';
import { User } from '../../models';
import { accountRole } from '../../account-role';
import { MessagingService } from '../../services/messaging.service';

export interface DashboardAlert {
  id: number;
  message: string;
  createdAt: string;
  tab?: string;
  read?: boolean;
  target?:
    | {
        type:
          | 'booking'
          | 'visit'
          | 'payment'
          | 'lease'
          | 'user'
          | 'property'
          | 'maintenance'
          | 'utility_bill'
          | 'support'
          | 'room'
          | 'review'
          | 'property_team';
        threadId?: number;
        recordId: number;
      }
    | { type: 'rent_due'; recordId: number; rentMonth: string };
}

@Component({
  selector: 'app-dashboard-toolbar',
  standalone: true,
  imports: [LoadingSkeletonComponent, HelpTutorialsComponent,
    ActionConfirmationComponent,
    SupportComponent,
    ConversationPopupComponent,
    AccountSecurityComponent,
    AccountPrivacyComponent,
    ProfileAvatarComponent,
    CommonModule,
    VerificationHistoryDialogComponent,
    ProfilePhotoEditorComponent,
  ],
  templateUrl: './dashboard-toolbar.component.html',
  styleUrls: ['./dashboard-toolbar.component.css','./dashboard-toolbar.component-section-2.css','./dashboard-toolbar.component-section-3.css'],
})
export class DashboardToolbarComponent implements OnChanges {
  readonly accountRole = accountRole;
  readonly ownerVerificationComplete = ownerVerificationComplete;
  readonly messaging = inject(MessagingService);
  @Input() managerWorkspace?: { property?: ManagerTutorialProperty; supportOpen: boolean };
  get showTutorials(): boolean {
    if (this.managerWorkspace) return !!this.managerWorkspace.property && !this.managerWorkspace.supportOpen;
    return this.user.role === 'owner' || this.user.role === 'tenant';
  }
  readonly tutorials = viewChild(HelpTutorialsComponent);
  openTutorials(): void {
    this.close();
    this.tutorials()?.open();
  }
  tutorialDestination(destination: string): void {
    if (this.managerWorkspace) { this.openTab(destination); return; }
    if (destination === 'browse') { void this.router.navigateByUrl('/browse'); return; }
    if (destination === 'onboarding') { this.openOwnerApplication(); return; }
    if (destination === 'property-team') { this.openPropertyTeam(); return; }
    this.openTab(destination);
  }
  focusAccount(): void {
    afterNextRender(() => this.accountButton()?.nativeElement.focus({preventScroll: true}), {injector: this.popupInjector});
  }
  readonly support = inject(SupportService);
  private readonly router = inject(Router);
  @Input({ required: true }) user!: User;
  @Input() shortcuts: { id: string; label: string; icon: string }[] = [];
  @Input() alerts: DashboardAlert[] = [];
  readonly popupConversation = signal<{ kind: 'support' | 'chat'; id: number } | null>(null);
  private readonly messagesButton = viewChild<ElementRef<HTMLButtonElement>>('messagesButton');
  private readonly popupInjector = inject(Injector);
  closeConversationPopup(): void {
    this.popupConversation.set(null);
    afterNextRender(() => this.messagesButton()?.nativeElement.focus(), {
      injector: this.popupInjector,
    });
  }
  @Output() readonly tabRequested = new EventEmitter<string>();
  @Output() readonly logoutRequested = new EventEmitter<void>();
  @Output() readonly alertRequested = new EventEmitter<DashboardAlert>();
  @Output() readonly alertsRead = new EventEmitter<number[]>();
  readonly openPanel = signal<'apps' | 'messages' | 'notifications' | 'profile' | null>(null);
  private readonly readIds = signal(new Set<number>());
  readonly alertFilter = signal<'all' | 'unread'>('all');
  photoFailed = false;
  readonly historyOpen = signal(false);
  closeHistory(): void {
    this.historyOpen.set(false);
    this.focusProfileOption('.toolbar-verification-history');
  }
  readonly signOutOpen = signal(false);
  readonly securityOpen = signal(false);
  readonly securityDialog = viewChild<ElementRef<HTMLDialogElement>>('securityDialog');
  readonly securityAction = signal<SecurityAction>('password');
  readonly profileSection = signal<'security' | 'legal' | null>(null);
  readonly acknowledgmentsOpen = signal(false);
  readonly acknowledgmentsDialog =
    viewChild<ElementRef<HTMLDialogElement>>('acknowledgmentsDialog');
  openSecurity(action: SecurityAction = 'password'): void {
    this.close();
    this.securityAction.set(action);
    this.securityOpen.set(true);
  }
  backSecurity(): void {
    this.closeSecurity();
    this.openPanel.set('profile');
    this.profileSection.set('security');
    this.focusProfileOption('[data-security-action="' + this.securityAction() + '"]');
  }
  openAcknowledgments(): void {
    this.close();
    this.acknowledgmentsOpen.set(true);
  }
  closeAcknowledgments(back = false): void {
    this.acknowledgmentsDialog()?.nativeElement.close();
    this.acknowledgmentsOpen.set(false);
    if (back) {
      this.openPanel.set('profile');
      this.profileSection.set('legal');
      this.focusProfileOption('[data-acknowledgments]');
    } else this.accountButton()?.nativeElement.focus();
  }
  private focusProfileOption(selector: string): void {
    afterNextRender(
      () => this.profilePanel()?.nativeElement.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true }),
      { injector: this.popupInjector },
    );
  }
  private readonly profilePanel = viewChild<ElementRef<HTMLElement>>('profilePanel');
  sectionChanged(section: 'security' | 'legal', event: Event): void {
    const open = (event.target as HTMLDetailsElement).open;
    if (open) this.profileSection.set(section);
    else if (this.profileSection() === section) this.profileSection.set(null);
  }
  authenticatorEnabled(): boolean {
    return this.session.user()?.mfa_enabled ?? this.user.mfa_enabled ?? false;
  }
  closeSecurity(): void {
    this.securityDialog()?.nativeElement.close();
    this.securityOpen.set(false);
    this.accountButton()?.nativeElement.focus();
  }
  readonly photoEditorOpen = signal(false);
  readonly photoSaving = signal(false);
  readonly photoNotice = signal('');
  private readonly session = inject(AuthSessionService);
  private readonly photoDialog = viewChild<ElementRef<HTMLDialogElement>>('photoDialog');
  private readonly accountButton = viewChild<ElementRef<HTMLButtonElement>>('accountButton');
  private noticeTimer?: ReturnType<typeof setTimeout>;
  constructor() {
    effect(() => {
      const d = this.acknowledgmentsDialog()?.nativeElement;
      if (d && !d.open) d.showModal();
    });
    effect(() => {
      const d = this.securityDialog()?.nativeElement;
      if (d && !d.open) d.showModal();
    });
    effect(() => {
      const dialog = this.photoDialog()?.nativeElement;
      if (dialog && !dialog.open) dialog.showModal();
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.noticeTimer));
  }
  openOwnerApplication(): void {
    this.close();
    void this.router.navigateByUrl('/owner-onboarding');
  }
  editPhoto(): void {
    this.close();
    this.photoEditorOpen.set(true);
  }
  closePhoto(): void {
    if (this.photoSaving()) return;
    this.photoDialog()?.nativeElement.close();
    this.photoEditorOpen.set(false);
    this.accountButton()?.nativeElement.focus();
  }
  cancelPhoto(event: Event): void {
    event.preventDefault();
    this.closePhoto();
  }
  savePhoto(url: string): void {
    this.session.updateProfilePhoto(url);
    this.photoFailed = false;
    this.photoSaving.set(false);
    this.closePhoto();
    this.photoNotice.set('Profile photo updated.');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.photoNotice.set(''), 10000);
  }

  toggle(panel: 'apps' | 'messages' | 'notifications' | 'profile'): void {
    this.openPanel.set(this.openPanel() === panel ? null : panel);
    this.profileSection.set(null);
    if (panel === 'messages' && this.openPanel() === 'messages' && this.user.role === 'admin')
      this.support.refresh();
    if (panel === 'notifications') this.alertFilter.set('all');
  }
  ngOnChanges(changes: SimpleChanges): void {
    const previous = changes['user']?.previousValue as User | undefined;
    if ((previous && previous.id !== this.user.id) || !ownerVerificationComplete(this.user)) this.historyOpen.set(false);
    if (previous?.profile_image !== this.user.profile_image) this.photoFailed = false;
    if (previous && (previous.id !== this.user.id || previous.role !== this.user.role)) {
      this.readIds.set(new Set());
      this.close();
      this.securityOpen.set(false);
      this.acknowledgmentsOpen.set(false);
      this.signOutOpen.set(false);
      this.popupConversation.set(null);
    }
  }
  @HostListener('document:keydown.escape')
  close(): void {
    if (this.managerWorkspace && this.openPanel() === 'profile') this.accountButton()?.nativeElement.focus({ preventScroll: true });
    this.openPanel.set(null);
    this.profileSection.set(null);
  }
  isUnread(alert: DashboardAlert): boolean {
    return !alert.read && !this.readIds().has(alert.id);
  }
  visibleAlerts(): DashboardAlert[] {
    return this.alerts.filter(
      (alert) => this.user.role !== 'admin' || alert.target?.type !== 'support',
    );
  }
  messageUnreadCount(): number {
    return this.user.role === 'admin' ? this.support.unread() : this.messaging.unreadCount();
  }
  supportPreviews() {
    return this.support
      .tickets()
      .filter((ticket) => !ticket.is_archived)
      .sort(
        (a, b) =>
          (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0) ||
          Number(b.id) - Number(a.id),
      )
      .slice(0, 5);
  }
  openSupportTicket(id: number): void {
    const value = Number(id);
    if (this.user.role !== 'admin' || !Number.isSafeInteger(value) || value < 1) return;
    this.close();
    this.popupConversation.set({ kind: 'support', id: value });
  }
  unreadCount(): number {
    return this.visibleAlerts().filter((alert) => this.isUnread(alert)).length;
  }
  alertGroups(): { label: string; records: DashboardAlert[] }[] {
    const unread = this.visibleAlerts().filter((alert) => this.isUnread(alert)),
      read = this.visibleAlerts().filter((alert) => !this.isUnread(alert));
    return [
      { label: 'Unread', records: unread },
      ...(this.alertFilter() === 'all' ? [{ label: 'Earlier', records: read }] : []),
    ].filter((group) => group.records.length);
  }
  markRead(ids: number[]): void {
    this.readIds.update((read) => new Set([...read, ...ids]));
    this.alertsRead.emit(ids);
  }
  markAllRead(): void {
    this.markRead(
      this.visibleAlerts()
        .filter((alert) => this.isUnread(alert))
        .map((alert) => alert.id),
    );
  }
  alertIcon(alert: DashboardAlert): string {
    return (
      (
        {
          room: '⌂', review: '★', support: '?',
          booking: '▣',
          visit: '◷',
          payment: '₱',
          lease: '⌂',
          rent_due: '₱',
          utility_bill: '⚡',
          user: '♙',
          property: '⌂',
          maintenance: '⚒',
        } as Record<string, string>
      )[alert.target?.type || ''] || '●'
    );
  }
  openTab(id: string): void {
    this.close();
    this.tabRequested.emit(id);
  }
  openPropertyTeam(): void { this.close(); void this.router.navigate(['/property-team']); }
  openAlert(alert: DashboardAlert): void {
    this.markRead([alert.id]);
    this.close();
    if (alert.target?.type === 'property_team' && alert.target.threadId) {
      void this.router.navigate(['/dashboard'], {queryParams:{tab:'messages',inbox:'team',teamProperty:alert.target.recordId,teamThread:alert.target.threadId}});
      return;
    }
    if (alert.target?.type === 'property_team') { void this.router.navigate(['/property-team'], {queryParams: {property: alert.target.recordId}}); return; }
    this.alertRequested.emit(alert);
  }
  inboxChats() {
    return this.messaging
      .conversations()
      .filter((chat) => !chat.is_archived)
      .slice(0, 5);
  }
  openConversation(id: number): void {
    const value = Number(id);
    if (this.user.role === 'admin' || !Number.isSafeInteger(value) || value < 1) return;
    this.close();
    this.popupConversation.set({ kind: 'chat', id: value });
  }
  logout(): void {
    this.close();
    this.signOutOpen.set(true);
  }
  cancelSignOut(): void {
    this.signOutOpen.set(false);
    afterNextRender(() => this.accountButton()?.nativeElement.focus({ preventScroll: true }), {
      injector: this.popupInjector,
    });
  }
  confirmSignOut(): void {
    if (!this.signOutOpen()) return;
    this.signOutOpen.set(false);
    this.logoutRequested.emit();
  }
  profilePhoto(): string | null {
    const photo = this.user.profile_image;
    if (!photo || this.photoFailed) return null;
    const url = /^(https?:|data:)/.test(photo)
      ? photo
      : `http://localhost:5000${photo.startsWith('/') ? '' : '/'}${photo}`;
    return backendUrl(url, window.location);
  }
}
