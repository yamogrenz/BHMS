import { LeaseSettlementComponent } from './leases/lease-settlement.component';
import { ManagerActivityComponent } from '../shared/manager-activity.component';
import { StaffReviewsComponent } from '../reviews/staff-reviews.component';
import { reconcileRecords } from '../../services/live-records';
import { SystemLogsComponent } from './system-logs/system-logs.component';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import {bookingStatusLabel, nextBookingAction} from './bookings/booking-guidance';
import {visitIsArchived,visitCanArchive} from './visits/visit-archive';
import {OwnerPropertyCardComponent} from './properties/owner-property-card/owner-property-card.component';
import {RoomPricePipe} from '../../services/room-price.pipe';
import { preparePhoto, photoDataUrl, photoSelectionError, photoPreparationError } from '../../services/photo-preparation';
import { bookingApprovalIssue as capacityIssue } from './bookings/booking-capacity';
import { BookingRentSchedule, BookingRentScheduleComponent } from './bookings/booking-rent-schedule.component';
import { ActionConfirmationComponent } from './shared/action-confirmation/action-confirmation.component';
import { MessageOwnerComponent } from '../shared/message-owner/message-owner.component';
import { recordMessageFor, tenantMessageFor, type OwnerMessageRequest, type RecordMessageRequest } from '../shared/message-owner/owner-message';
import { TenantBrowseComponent } from '../tenant-browse/tenant-browse.component';
import { sessionInputChanges, sameCredentials } from '../../services/session-identity';
import { PropertyCreateComponent } from './properties/property-create/property-create.component';
import { SupportComponent } from './support/support.component';
import { SupportService } from '../../services/support.service';
import {groupReceipts} from '../room-payments/group-receipts';
import { RoomEditFieldsComponent } from './rooms/room-edit-fields/room-edit-fields.component';
import { depositMonthsFor } from '../shared/upfront-costs/deposit-rule';
import { UpfrontCostsComponent } from "../shared/upfront-costs/upfront-costs.component";
import { LeaseRentTermsComponent } from './leases/lease-rent-terms.component';
import { OwnerPaymentFiltersComponent, type OwnerPaymentFilters } from './payments/owner-payment-filters.component';
import { UtilityBillsComponent } from '../utility-bills/utility-bills.component';
import { ProfileAvatarComponent } from '../shared/profile-avatar/profile-avatar.component';
import {AccountDetailsComponent} from './users/account-details/account-details.component';
import { UserDirectoryService } from '../../services/user-directory.service';
import { DashboardRefreshService } from '../../services/dashboard-refresh.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { automaticRefresh } from '../../services/automatic-refresh';
import { CommonModule, CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import {
  Component,
  DestroyRef,
  EventEmitter,
  ElementRef,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewEncapsulation,
  ViewChild,
  Injector,
  afterNextRender,
  inject,
  computed,
  effect,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, Observable, finalize, timeout, catchError, of, from, concatMap, toArray, tap, map } from 'rxjs';
import { User } from '../../models';
import { accountRole } from '../../account-role';
import { DashboardAlert, DashboardToolbarComponent } from '../dashboard-toolbar/dashboard-toolbar.component';
import { MessagesComponent } from '../messages/messages.component';
import { MessagingService } from '../../services/messaging.service';
import { ScrollableTableDirective } from './shared/scrollable-table/scrollable-table.directive';
import { ResponsiveFiltersComponent } from './shared/responsive-filters/responsive-filters.component';
import type { DepositPaymentRequest, RentPaymentRequest } from '../room-payments/room-payments.component';
import { RoomPaymentsComponent } from '../room-payments/room-payments.component';
import { AdminOverviewComponent } from './overview/admin/admin-overview.component';
import { ReportsComponent } from './reports/reports.component';
import { OwnerOverviewComponent } from './overview/owner/owner-overview.component';
import type { OverviewDestination } from './overview/admin/admin-overview.component';
import { OverviewSource, OverviewSources } from './overview/admin/admin-overview.data';
import { RoomCapacityComponent } from './rooms/room-capacity/room-capacity.component';
import { roomCapacityState } from '../../services/room-capacity';
import { RoomInventoryFiltersComponent } from './rooms/room-inventory-filters/room-inventory-filters.component';
import { defaultRoomInventoryFilters, filterRoomInventory, RoomInventoryFilters } from './rooms/room-inventory-filters/room-inventory-filters';
import { OwnerLeasesComponent } from './leases/owner-leases/owner-leases.component';
import { LeaseRecord as Lease } from './leases/lease-records';
import { LeaseReactivateComponent } from './leases/lease-reactivate/lease-reactivate.component';
import { LeaseEditorComponent } from './leases/lease-editor/lease-editor.component';
import { TenantBookingsComponent } from './bookings/tenant-bookings/tenant-bookings.component';
import { TenantLeasesComponent } from './leases/tenant-leases/tenant-leases.component';
import { OwnerBookingDetailsComponent } from './bookings/owner-booking-details/owner-booking-details.component';
import { canDeleteBooking, canSelectBooking } from './bookings/booking-lifecycle';
import { OwnerBookingActionsComponent } from './bookings/owner-booking-actions/owner-booking-actions.component';
import type { BookingActionResult } from './bookings/owner-booking-actions/owner-booking-actions.component';
import { SidebarBadgeState, RecordBadgeTab } from './layout/notifications/sidebar-badge-state';
import { RecordActivityService } from '../../services/record-activity.service';
import { RecordActivityDirective } from './shared/record-activity/record-activity.directive';
import { VisitDetailsComponent } from './visits/visit-details/visit-details.component';
import { TenantVisitActionsComponent } from './visits/tenant-visit-actions/tenant-visit-actions.component';
import { RoomPhotosComponent } from './shared/room-photos/room-photos.component';
import type { VisitRequest } from './visits/visit-request';
import { ownerCanDeleteVisit } from './visits/visit-deletion';
import { NOTIFICATION_DURATION_MS, transientMessage } from '../../services/transient-message';
import { EditorConfirmationComponent } from './shared/editor-confirmation/editor-confirmation.component';
import type { EditorDecision } from './shared/editor-confirmation/editor-decision';
import { DashboardSidebarComponent } from './layout/sidebar/dashboard-sidebar.component';
import type { DashboardNavItem } from './layout/sidebar/dashboard-sidebar.component';
import { TenantOverviewComponent } from './overview/tenant/tenant-overview.component';
import { MaintenanceComponent, type MaintenanceRequest } from './maintenance/maintenance.component';

import type { UserDeletionAccount } from './users/user-deletion-account';
import type { Booking } from './bookings/booking';
import type { Property, AdminPropertyActionKind, AdminPropertyDeletionCheck } from './properties/property';
import type { Room } from './rooms/room';
import type { Payment } from './payments/payment';
import { TenantPaymentsComponent } from './payments/tenant-payments/tenant-payments.component';
import type { RentReminder } from './payments/rent-reminder';

@Component({
  selector: 'app-dashboard',
  imports: [LeaseRentTermsComponent, BookingRentScheduleComponent, ReportsComponent, LeaseSettlementComponent, ManagerActivityComponent, RoomEditFieldsComponent, StaffReviewsComponent, SystemLogsComponent, LoadingSkeletonComponent, OwnerPropertyCardComponent,RoomPricePipe,ActionConfirmationComponent,MessageOwnerComponent,TenantBrowseComponent,PropertyCreateComponent,SupportComponent,UpfrontCostsComponent,OwnerPaymentFiltersComponent,UtilityBillsComponent,ProfileAvatarComponent,AccountDetailsComponent,CommonModule, FormsModule, CurrencyPipe, DatePipe, TitleCasePipe, DashboardToolbarComponent, MessagesComponent, ScrollableTableDirective, ResponsiveFiltersComponent, RoomPaymentsComponent, TenantPaymentsComponent, AdminOverviewComponent, OwnerOverviewComponent, RoomCapacityComponent, RoomInventoryFiltersComponent, OwnerLeasesComponent, LeaseReactivateComponent, LeaseEditorComponent, TenantBookingsComponent, TenantLeasesComponent, OwnerBookingDetailsComponent, OwnerBookingActionsComponent, RecordActivityDirective, VisitDetailsComponent, TenantVisitActionsComponent, RoomPhotosComponent, EditorConfirmationComponent, DashboardSidebarComponent, TenantOverviewComponent, MaintenanceComponent],
  templateUrl: './dashboard.component.html',
  styleUrls: [
    './rooms/room-visibility.css','./shared/dialog-actions.css', '../../app.css','../../app-section-2.css','../../app-section-3.css', './visits/visit-requests.css', './layout/dashboard-header.css', './rooms/styles/room-deletion.css', './payments/tenant-payments/tenant-payments-layout.css', './payments/owner-payments.css', './payments/owner-payment-columns.css','./payments/owner-payments-refresh.css','./payments/owner-payment-metrics-compact.css', './overview/owner/owner-overview-layout.css', './overview/tenant/tenant-overview-layout.css', './layout/dashboard-docked-header.css', './visits/styles/tenant-visit-list.css','./visits/styles/tenant-visit-archive.css', './shared/owner-records-refresh.css','./leases/styles/owner-lease-details-refresh.css','./properties/styles/admin-properties-refresh.css','./properties/styles/admin-property-review-refresh.css','./users/styles/admin-users-refresh.css','./users/styles/account-details-refresh.css'],
  styles: [
    `
      .main-content:has(> app-tenant-bookings, > app-tenant-leases, > app-maintenance-requests, > app-customer-support) { display:flex; flex-direction:column; overflow:hidden; }
      .clickable{cursor:pointer;color:#176b65}.clickable:hover{text-decoration:underline}.details-overlay{position:fixed;inset:0;z-index:30;display:grid;place-items:center;background:#102f37aa;padding:1rem}.details-modal{position:relative;width:min(560px,100%);max-height:90vh;overflow:auto;background:#fff;border-radius:16px;padding:2rem;box-shadow:0 25px 80px #0004}.details-modal h2{margin:.4rem 0 1rem}.details-modal p{color:#647278;line-height:1.6}.modal-close{position:absolute;right:1rem;top:.7rem;border:0;background:none;font-size:1.5rem}.photo-strip{display:flex;gap:.6rem;flex-wrap:wrap;margin-top:1rem}.photo-strip img{width:110px;height:80px;object-fit:cover;border-radius:8px}
    `,
    `.account-review{width:min(760px,100%)}.document-thumbnail{cursor:zoom-in}.document-lightbox{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:2rem;background:#071d22e0}.document-lightbox img{max-width:min(1100px,96vw);max-height:90vh;object-fit:contain;border-radius:10px;box-shadow:0 20px 70px #000}.document-close{position:fixed;top:1rem;right:1.25rem;z-index:51;color:#fff;font-size:2rem}`,
    `.property-editor{width:min(680px,100%);padding:1.75rem}.property-editor h2{margin-bottom:.35rem}.property-edit-form{display:grid;gap:.9rem;margin-top:1.3rem}.property-edit-form label{display:grid;gap:.4rem;color:#19323a;font-size:.8rem;font-weight:800}.property-edit-form input,.property-edit-form textarea{width:100%;box-sizing:border-box;border:1px solid #d6e1e0;border-radius:9px;padding:.7rem .8rem;color:#183039;font:inherit;background:#fff}.property-edit-form textarea{resize:vertical;min-height:84px}.modal-field-grid{display:grid;grid-template-columns:1fr 1fr;gap:.9rem}.modal-actions{display:flex;justify-content:flex-end;gap:.7rem;margin-top:.35rem}.modal-actions .primary{width:auto;padding:.7rem 1.15rem}@media(max-width:540px){.property-editor{padding:1.35rem}.modal-field-grid{grid-template-columns:1fr}.modal-actions{flex-direction:column-reverse}.modal-actions .primary,.modal-actions .mini{width:100%}}`,
    `.property-success-toast{position:fixed;right:1.25rem;bottom:1.25rem;z-index:60;display:flex;align-items:flex-start;gap:.8rem;width:min(390px,calc(100vw - 2.5rem));padding:1rem;background:var(--notification-success-background);color:var(--notification-success-text);border-radius:12px;box-shadow:0 16px 44px #0004}.property-success-toast strong{display:block;margin-bottom:.15rem}.property-success-toast p{margin:0;color:var(--notification-success-muted);font-size:.84rem}.property-success-toast button{margin-left:auto;border:0;background:transparent;color:var(--notification-success-text);font-size:1.4rem;line-height:1}`,
    `@keyframes card-in{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:translateY(0)}}`,
    `.dashboard-add-button{width:auto;padding:.65rem 1rem}.creation-modal{width:min(580px,100%);padding:1.75rem;animation:card-in .18s ease-out}.creation-modal.form-card form{margin-top:1.25rem}.creation-modal .modal-close{background:#eef4f3;border-radius:7px;font-size:1.2rem;line-height:1.2}.creation-modal textarea{width:100%;box-sizing:border-box}`,
    `.property-creation-modal{width:min(860px,100%);padding:2.25rem}.property-creation-modal h3{margin:0 0 .35rem;font-size:1.45rem}.property-creation-modal>p{margin:0;color:#4e5f64;font-size:.93rem}.property-creation-form{display:grid;gap:1rem;margin-top:1.3rem}.property-creation-form label{display:grid;gap:.4rem;color:#172f35;font-size:.84rem;font-weight:800}.property-creation-form input,.property-creation-form select{width:100%;box-sizing:border-box;min-height:48px;border:1px solid #ccd9d8;border-radius:10px;padding:.7rem .85rem;background:#fff;color:#1a3036;font:inherit}.property-creation-form input:focus,.property-creation-form select:focus{outline:3px solid #c5e8e2;border-color:#167a72}.property-creation-grid{display:grid;grid-template-columns:1fr 1fr;gap:1rem}.contact-number-field{display:flex;gap:.65rem;align-items:center}.country-code{display:grid;place-items:center;min-height:48px;padding:0 .85rem;border:1px solid #ccd9d8;border-radius:10px;background:#f0f5f4;color:#29454a;font-weight:800}.permit-dropzone{position:relative;grid-template-columns:auto 1fr;align-items:center;min-height:92px;padding:1rem;border:2px dashed #3c817a!important;border-radius:12px;background:#edf8f6;color:#153d38;cursor:pointer}.permit-dropzone input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.permit-file-icon{display:grid;place-items:center;width:42px;height:50px;border-radius:8px;background:#fff;color:#17786f;font-size:1.55rem}.permit-dropzone strong{font-size:.88rem}.permit-dropzone em{color:#117269;font-style:normal}.permit-dropzone small{color:#61777a;font-size:.74rem;font-weight:600}.permit-preview-strip{display:flex;gap:.55rem;flex-wrap:wrap;margin-top:-.35rem}.permit-preview-strip img{width:68px;height:56px;object-fit:cover;border:1px solid #c7e1dc;border-radius:7px;background:#edf5f3}.permit-count{margin-top:-.6rem;color:#345c59;font-size:.78rem;font-weight:700}.property-submit{width:100%;margin-top:.25rem;padding:.85rem 1rem;font-size:1rem}@media(max-width:600px){.property-creation-modal{padding:1.5rem}.property-creation-grid{grid-template-columns:1fr}.contact-number-field{gap:.45rem}.permit-dropzone{min-height:80px}}`,
    `.owner-room-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:1rem}.owner-room-card{overflow:hidden;border:1px solid #d8e4e2;border-radius:13px;background:#fff;box-shadow:0 7px 18px #153d3c12;cursor:pointer}.owner-room-image{position:relative;display:grid;height:150px;min-height:150px;max-height:150px;overflow:hidden;place-items:center;background:linear-gradient(145deg,#dcefeb,#b8ded7);color:#1b716a}.owner-room-image img{position:absolute;inset:0;display:block;width:100%!important;height:100%!important;max-height:100%!important;object-fit:cover!important;object-position:center}.owner-room-image>span:not(.room-status){font-size:2rem}.owner-room-image small{position:absolute;bottom:1rem;font-size:.72rem;font-weight:800}.room-status{position:absolute;right:.65rem;bottom:.6rem;background:#fff!important;box-shadow:0 2px 7px #0002;text-transform:capitalize}.owner-room-body{padding:.8rem}.room-property{margin:0;color:#66827f;font-size:.68rem;font-weight:800;letter-spacing:.03em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.owner-room-card h4{margin:.3rem 0;font-size:.98rem;letter-spacing:-.02em}.room-description{display:-webkit-box;min-height:2.6rem;margin:0;color:#57676d;font-size:.74rem;line-height:1.35;overflow:hidden;-webkit-line-clamp:2;-webkit-box-orient:vertical}.room-stat-row{display:grid;grid-template-columns:.7fr 1.3fr;gap:.5rem;margin:.75rem 0}.room-stat-row span{display:grid;gap:.15rem}.room-stat-row small{color:#78878c;font-size:.64rem}.room-stat-row strong{font-size:.8rem;color:#192b31;white-space:nowrap}.room-card-actions{display:grid;grid-template-columns:1fr 1fr;gap:.45rem}.room-card-actions .mini{margin:0;padding:.48rem .35rem;text-align:center}.room-edit{background:#e6f3f1;color:#165a54}.owner-room-empty{grid-column:1/-1;padding:2.5rem 1rem;border:1px dashed #c9dcda;border-radius:12px;text-align:center;color:#576a70}.owner-room-empty p{margin:.4rem 0 0;font-size:.82rem}@media(max-width:600px){.owner-room-grid{grid-template-columns:1fr 1fr;gap:.7rem}.owner-room-image{height:110px;min-height:110px;max-height:110px}.owner-room-body{padding:.65rem}.room-stat-row{grid-template-columns:1fr}.room-card-actions{grid-template-columns:1fr}.owner-room-card h4{font-size:.88rem}}@media(max-width:390px){.owner-room-grid{grid-template-columns:1fr}.owner-room-image{height:150px;min-height:150px;max-height:150px}}`,
    `.room-status[data-status=occupied]{color:#a32e40;background:#fbe9ec!important}.room-status[data-status=maintenance]{color:#8b3734;background:#fde2df!important}`,
    `.room-details-modal{width:min(650px,100%)}.room-detail-stats span{display:grid}.room-gallery{position:relative;display:grid;place-items:center;overflow:hidden}.room-gallery>img{display:block}.gallery-arrow{position:absolute;top:50%;width:38px;height:38px;transform:translateY(-50%);border:0;border-radius:50%;background:#ffffffe8;color:#174b47;font-size:2rem;line-height:1;box-shadow:0 3px 12px #0003}.gallery-arrow:hover{background:#fff}.gallery-arrow.previous{left:.75rem}.gallery-arrow.next{right:.75rem}.gallery-counter{position:absolute;right:.75rem;bottom:.7rem;padding:.25rem .5rem;border-radius:999px;background:#102f37d9;color:#fff;font-size:.72rem;font-weight:800}`,
    `.property-gallery{position:relative;display:grid;place-items:center;min-height:260px;margin:1rem 0;overflow:hidden;border-radius:12px;background:#e3efec}.property-gallery>img{display:block;width:100%;height:min(390px,50vh);object-fit:contain;background:#102f37}.property-gallery-empty{color:#58716e;font-size:.85rem}@media(max-width:540px){.property-gallery{min-height:200px}}`,
    `.user-filters{display:flex;gap:.8rem;flex-wrap:wrap;margin:0 0 1.2rem}.user-filters label{display:grid;gap:.3rem;color:#647278;font-size:.72rem;font-weight:800}.user-filters select{min-width:150px;padding:.55rem .65rem;border:1px solid #d9e4e1;border-radius:7px;background:#fff;color:#24363c}`,
    `.permit-preview-strip figure{position:relative;width:68px;height:56px;margin:0}.permit-preview-strip img{display:block}.remove-permit-photo{position:absolute;top:-.35rem;right:-.35rem;display:grid;width:22px;height:22px;place-items:center;padding:0;border:0;border-radius:50%;background:#fff;color:#a33d39;font-size:1rem;line-height:1;box-shadow:0 1px 5px #0004}.remove-permit-photo:hover{background:#fbe2df}.property-creation-form textarea{width:100%;box-sizing:border-box;min-height:92px;resize:vertical;border:1px solid #ccd9d8;border-radius:10px;padding:.7rem .85rem;font:inherit}.property-rules{margin:1rem 0;padding:.9rem 1rem;border-left:3px solid #25847a;border-radius:8px;background:#f1f8f6}.property-rules h3{margin:0 0 .35rem;font-size:.9rem}.property-rules p{margin:0;white-space:pre-line}`,
    `.owner-bookings-card,.owner-leases-card{padding:1.7rem}.booking-filter-bar label,.lease-filter-bar label{display:grid;gap:.35rem;color:#52676b;font-size:.72rem;font-weight:800}.booking-filter-bar input,.booking-filter-bar select,.lease-filter-bar input,.lease-filter-bar select{width:100%;box-sizing:border-box;min-height:42px;border:1px solid #cbdad7;border-radius:8px;padding:.55rem .65rem;background:#fff;color:#1c3439;font:inherit}.owner-bookings-table small,.owner-leases-table small{display:block;margin-top:.18rem;color:#687d80;font-size:.72rem}.owner-bookings-table .tenant-name,.owner-leases-table .tenant-name{color:#176b65}.owner-bookings-table td,.owner-leases-table td{vertical-align:middle}.owner-bookings-table .mini{margin:.1rem .25rem .1rem 0}.booking-record{cursor:pointer}.booking-record:hover td{background:#edf7f5}@media(max-width:650px){.owner-bookings-card,.owner-leases-card{padding:1rem}.owner-bookings-table,.owner-leases-table{font-size:.8rem}.owner-bookings-table th,.owner-bookings-table td,.owner-leases-table th,.owner-leases-table td{padding:.6rem .45rem}}`,
    `.delete-booking-confirmation{width:min(470px,100%);padding:1.8rem}.delete-booking-confirmation h2{margin:.25rem 0 .65rem}.delete-booking-confirmation p{color:#5e7074;line-height:1.55}.delete-booking-confirmation .modal-actions{margin-top:1.35rem}.delete-booking-confirmation .reject{border:0;background:#c24c45;color:#fff}`,
    `.selection-column{width:38px;text-align:center}.selection-column input{width:16px;height:16px;accent-color:#177a72;cursor:pointer}.booking-menu-column{width:1%;white-space:nowrap}.booking-action-menu{position:relative;display:flex;align-items:center;gap:.25rem}.booking-menu-toggle{display:grid;place-items:center;width:32px;height:32px;padding:0;border:1px solid #d4e1df;border-radius:8px;background:#fff;color:#31575a;font-size:1.25rem;line-height:1;cursor:pointer}.booking-menu-toggle:hover{background:#edf6f4}.booking-menu-popover{position:absolute;z-index:6;top:calc(100% + .35rem);right:0;min-width:126px;padding:.3rem;border:1px solid #d7e3e0;border-radius:9px;background:#fff;box-shadow:0 10px 24px #163a3726}.booking-menu-popover button{width:100%;border:0;border-radius:6px;padding:.55rem .65rem;background:transparent;color:#a83d39;text-align:left;font:inherit;font-size:.78rem;font-weight:800;cursor:pointer}.booking-menu-popover button:hover{background:#fce9e7}.bulk-booking-delete{width:auto;margin-left:auto;white-space:nowrap}@media(max-width:650px){.bulk-booking-delete{width:100%;margin-top:.6rem}.owner-bookings-card .card-heading{display:block}.booking-action-menu{gap:.15rem}.booking-menu-toggle{width:29px;height:29px}}`,
    `.visit-requests-card{padding:1.7rem}.visit-filter-bar{display:grid;grid-template-columns:minmax(240px,1.5fr) minmax(170px,.65fr);gap:.8rem;max-width:680px;margin:1.1rem 0 1.3rem;padding:1rem;border:1px solid #d9e5e2;border-radius:12px;background:#f8fbfa}.visit-filter-bar label{display:grid;gap:.35rem;color:#52676b;font-size:.72rem;font-weight:800}.visit-filter-bar input,.visit-filter-bar select{width:100%;min-height:42px;box-sizing:border-box;border:1px solid #cbdad7;border-radius:8px;padding:.55rem .65rem;background:#fff;color:#1c3439;font:inherit}.visit-requests-table td{vertical-align:middle}.visit-requests-table td small{display:block;margin-top:.18rem;color:#687d80;font-size:.72rem}.visit-requests-table td:first-child strong{color:#176b65}.visit-request-record{cursor:pointer}.visit-request-record:hover td,.visit-request-record:focus td{background:#edf7f5}.visit-request-record:focus{outline:2px solid #7ccbc0;outline-offset:-2px}.visit-details-modal{width:min(650px,100%)}@media(max-width:650px){.visit-requests-card{padding:1rem}.visit-filter-bar{grid-template-columns:1fr}.visit-requests-table{font-size:.8rem}.visit-requests-table th,.visit-requests-table td{padding:.6rem .45rem}}`,
  ],
  encapsulation: ViewEncapsulation.None,
})
export class DashboardComponent implements OnChanges, OnInit, OnDestroy {
  readonly support = inject(SupportService);
  readonly requestedSupportRecord = signal<{id:number;sequence:number}|null>(null);
  private supportAlertSequence = 0;
  private readonly photoInjector = inject(Injector);
  private readonly dataDestroyRef = inject(DestroyRef);
  private ownerPhotoViewer?: RoomPhotosComponent;
  @ViewChild('ownerPhotoViewer') set registerOwnerPhotoViewer(viewer: RoomPhotosComponent | undefined) {
    this.ownerPhotoViewer = viewer; if (viewer) this.queueOwnerPhotoOpen();
  }
  readonly ownerPhotos = signal<{photos: string[]; label: string; kind: 'room' | 'property'; previews: boolean; index: number; event: Event; opener?: HTMLElement} | null>(null);
  openOwnerPhotos(photos: readonly string[], label: string, kind: 'room' | 'property', index: number, event: Event, previews = true): void {
    event.stopPropagation();
    if (!photos.length || (this.user.role !== 'owner' && !(this.user.role === 'admin' && kind === 'property' && this.selectedProperty()))) return;
    const opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.ownerPhotoViewer?.closeViewer();
    this.ownerPhotos.set({photos: [...photos], label, kind, previews, index, event, opener});
    if (this.ownerPhotoViewer) this.queueOwnerPhotoOpen();
  }
  private queueOwnerPhotoOpen(): void {
    const selection = this.ownerPhotos(); if (!selection) return;
    afterNextRender(() => {
      if ((this.user.role === 'owner' || (this.user.role === 'admin' && selection.kind === 'property' && this.selectedProperty())) && this.ownerPhotos() === selection) this.ownerPhotoViewer?.openAt(selection.index, selection.event, selection.opener);
    }, {injector: this.photoInjector});
  }
  editRoomViewerPhotos(room: Room): string[] { return [...this.editorRoomPhotos(room).map(photo => photo.displayUrl), ...this.editRoomPhotoPreviews]; }
  readonly defaultRoomFilters = defaultRoomInventoryFilters;
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly messaging = inject(MessagingService);
  readonly tenantOwnerUnread = computed(() => this.messaging.conversations().filter(chat => chat.contact_role === 'owner' && !chat.is_archived).reduce((sum,chat) => sum + Math.max(0,Number(chat.unread_count)||0),0));
  readonly sidebarBadges = new SidebarBadgeState();
  readonly activity = inject(RecordActivityService);
  private readonly api = 'http://localhost:5000/api';
  private readonly refreshPolicy=inject(DashboardRefreshService);
  private readonly directory=inject(UserDirectoryService);
  readonly userPage=signal(1);
  userPages():number{return Math.max(1,Math.ceil(this.filteredUsers().length/50));}
  userPageRecords():User[]{const page=Math.min(this.userPage(),this.userPages());return this.filteredUsers().slice((page-1)*50,page*50);}
  changeUserPage(delta:number):void{this.userPage.set(Math.max(1,Math.min(this.userPages(),this.userPage()+delta)));}
  @Input({ required: true }) user!: User;
  @Input() token = '';
  @Output() readonly logoutRequested = new EventEmitter<void>();
  @Output() readonly browseRequested = new EventEmitter<void>();
  readonly page = signal('overview');
  readonly ownerPropertyView = signal<'grid' | 'list'>('grid');
  readonly adminPropertyView = signal<'grid' | 'list'>('grid');
  readonly ownerRoomView = signal<'grid' | 'list'>('grid');
  readonly mobileNavigationOpen = signal(false);
  @ViewChild(DashboardSidebarComponent) private sidebar?: DashboardSidebarComponent;
  readonly loading = signal(false);
  readonly loadingSources = signal<Record<string, number>>({});
  readonly settledSources = signal<Record<string, boolean>>({});
  readonly initialPageLoading = computed(() => {
    const page = this.page(), pending = this.loadingSources(), settled = this.settledSources();
    return page === 'overview'
      ? Object.keys(pending).some(key => pending[key] > 0 && !settled[key])
      : !!pending[page] && !settled[page];
  });
  readonly skeletonVariant = computed(() => this.page() === 'overview' ? 'dashboard' as const : ['properties','rooms'].includes(this.page()) ? 'cards' as const : 'rows' as const);
  readonly skeletonLabel = computed(() => 'Loading ' + (this.page() === 'overview' ? 'your overview' : this.page()));
  readonly adminOverviewSources = signal<OverviewSources>({ users:'loading',properties:'loading' });
  readonly ownerOverviewSources = signal<Record<string, 'loading' | 'ready' | 'error'>>({});
  readonly ownerOverviewNow = signal(new Date());
  readonly adminOverviewRefreshing = signal(false);
  readonly adminOverviewUpdatedAt = signal<string | null>(null);
  readonly adminOverviewNow = signal(new Date());
  private adminOverviewVersion = 0;
  private adminOverviewRequest = 0;
  private adminOverviewApplied: Record<OverviewSource,number> = { users:0,properties:0 };
  readonly notice = signal('');
  readonly dashboardAlerts = this.activity.alerts;
  readonly maintenanceRequests = signal<MaintenanceRequest[]>([]);
  readonly requestedMaintenanceRecord = signal<{id:number;sequence:number} | null>(null);
  private maintenanceActivityRequest = 0;
  private maintenanceAlertSequence = 0;
  readonly bookingStatusLabel=bookingStatusLabel; readonly nextBookingAction=nextBookingAction;
  readonly requestDeclineReason=signal('');
  readonly bookings = signal<Booking[]>([]);
  bookingSearchQuery = '';
  bookingStatusFilter = 'all';
  bookingPropertyFilter = 'all';
  bookingDateFilter = 'all';
  bookingStartDate = '';
  bookingEndDate = '';
  readonly properties = signal<Property[]>([]);
  readonly rooms = signal<Room[]>([]);
  readonly ownerRoomFilters = signal<RoomInventoryFilters>(defaultRoomInventoryFilters());
  readonly filteredOwnerRooms = computed(() => filterRoomInventory(this.rooms(), this.ownerRoomFilters()));
  readonly propertyMenuId = signal<number | null>(null);
  readonly payments = signal<Payment[]>([]);
  readonly ownerMessage = signal<RecordMessageRequest | null>(null);
  readonly recordMessageFor = recordMessageFor;
  readonly requestReview = signal<{kind:'booking'|'visit';ids:number[];status:'confirmed'|'rejected'|'approved'|'declined';records:string[]}|null>(null);
  readonly bookingSchedule = new BookingRentSchedule();
  readonly savingRequestReview = signal(false);
  readonly requestReviewError = signal('');
  private requestReviewVersion = 0;
  requestReviewTitle(): string {
    const review=this.requestReview();if(!review)return '';
    const approving=['confirmed','approved'].includes(review.status);
    return (approving?(review.kind==='booking'?'Accept ':'Approve '):'Decline ')+(review.ids.length===1?'':review.ids.length+' ')+review.kind+' request'+(review.ids.length===1?'?':'s?');
  }
  requestReviewDescription(): string {
    const review=this.requestReview();if(!review)return '';
    if(review.status==='confirmed'){const b=this.bookings().find(b=>Number(b.id)===review.ids[0]);return b?.reservation_fee_cents?(b.stay_type==='transient'||b.whole_room_capacity?'Temporarily holds the whole room for the requested dates.':'Temporarily holds one spot.')+' Payment is due after acceptance; the booking is confirmed after funds are verified. Other requests stay pending.':'Confirms the booking and creates a lease. No reservation payment is required. Other requests stay pending.';}
    if (review.status === 'approved') return 'Confirms 30-minute visits. If selected times overlap, review the requests individually.';
    return 'Tenants will see their requests as declined.';
  }
  cancelRequestReview(): void {if(!this.savingRequestReview()){this.requestReview.set(null);this.requestReviewError.set('');}}
  confirmRequestReview(): void {
    const review=this.requestReview();if(!review||this.savingRequestReview())return;
    if(review.kind==='booking' && review.status==='rejected' && (this.requestDeclineReason().trim().length<5 || this.requestDeclineReason().trim().length>500)){this.requestReviewError.set('Tell the tenant why this request was declined (5–500 characters).');return;}
    if (review.status === 'confirmed' && this.bookingSchedule.error()) return;
    const version=++this.requestReviewVersion,token=this.token;
    this.savingRequestReview.set(true);this.requestReviewError.set('');
    const action: Observable<VisitRequest[] | {status?:string;autoDeclinedIds?:Array<number|string>}>=review.kind==='visit'
      ?this.http.patch<VisitRequest[]>(this.api+'/visits/status',{ids:review.ids,status:review.status},{headers:this.headers()})
      :this.http.put<{status?:string;autoDeclinedIds?:Array<number|string>}>(this.api+'/bookings/'+review.ids[0],{
        status:review.status,
        ...(review.status === 'rejected' ? {declineReason:this.requestDeclineReason().trim()} : this.bookingSchedule.payload()),
      },{headers:this.headers()});
    action.subscribe({next:result=>{
      if(version!==this.requestReviewVersion||!sameCredentials(token,this.token))return;
      if(review.kind==='visit'&&Array.isArray(result)){
        const changed = new Map(result.map(visit => [Number(visit.id), {
          status: visit.status,
          confirmed_visit_date: visit.confirmed_visit_date,
          confirmed_visit_time: visit.confirmed_visit_time,
          visit_proposal_id: visit.visit_proposal_id,
        }]));
        this.visitRequests.update(rows => rows.map(row => changed.has(row.id) ? {...row, ...changed.get(row.id)} : row));
        this.selectedVisitRequest.update(row => row && changed.has(row.id) ? {...row, ...changed.get(row.id)} : row);this.resetVisitSelection();
      } else if(review.kind==='booking'){
        const actualStatus=!Array.isArray(result)&&result.status?result.status:review.status;
        this.bookings.update(rows=>rows.map(row=>row.id===review.ids[0]?{...row,...(!Array.isArray(result)?result:{}),status:actualStatus}:row));
        this.selectedBooking.update(row=>row&&row.id===review.ids[0]?{...row,...(!Array.isArray(result)?result:{}),status:actualStatus}:row);
      }
      this.savingRequestReview.set(false);this.requestReview.set(null);

      this.showNotice(review.kind==='booking'&&review.status==='confirmed'?(!Array.isArray(result)&&result.status==='awaiting_payment'?'Request accepted. Waiting for payment proof.':'Booking confirmed. The tenant can review move-in details.'):(review.kind==='visit'?'Visit request':'Booking request')+(review.ids.length===1?'':'s')+' '+(['approved','confirmed'].includes(review.status)?'approved.':'declined.'),false,review.kind==='visit'?'visits':'bookings');this.load();
    },error:error=>{
      if(version!==this.requestReviewVersion||!sameCredentials(token,this.token))return;
      this.savingRequestReview.set(false);this.requestReviewError.set(error.error?.message??'Could not save this decision. Please try again.');
      if (error.error?.code === 'VISIT_TIME_CONFLICT') this.load();
    }});
  }
  private ownerMessageTrigger?: HTMLElement;
  readonly selectedPayment = signal<Payment | null>(null);
  readonly rentReminders = signal<RentReminder[]>([]);
  readonly rentReminderError = signal('');
  readonly highlightedUtilityCharge=signal<number|null>(null);
  readonly requestedDepositPayment=signal<DepositPaymentRequest|null>(null);
  readonly requestedRentPayment = signal<RentPaymentRequest | null>(null);
  private rentPaymentRequestId = 0;
  private rentReminderLoadVersion = 0;
  private seenRentReminderKeys = new Set<string>();
  readonly visitRequests = signal<VisitRequest[]>([]);
  visitSearchQuery = '';
  visitStatusFilter = 'all';
  visitPropertyFilter = 'all';
  readonly visitArchiveView=signal<'active'|'archived'>('active');
  readonly visitArchiveConfirmation=signal<{visits:VisitRequest[];archived:boolean}|null>(null);
  readonly visitArchiveError=signal('');
  readonly visitIsArchived=visitIsArchived;
  readonly visitCanArchive=visitCanArchive;
  visitArchiveCount(archived:boolean):number{return this.visitRequests().filter(visit=>visitIsArchived(visit)===archived).length;}
  setVisitArchiveView(view:'active'|'archived'):void{
    if(this.updatingVisits()||this.deletingVisits())return;
    this.visitArchiveView.set(view);this.visitStatusFilter='all';this.visitSearchQuery='';this.resetVisitSelection();
  }
  selectedArchivableVisitIds(archived:boolean):number[]{return this.filteredVisitRequests().filter(visit=>this.selectedVisitIds().has(visit.id)&&(archived?visitCanArchive(visit):visitIsArchived(visit))).map(visit=>visit.id);}
  requestSelectedVisitsArchive(archived:boolean,record?:VisitRequest):void{
    if(this.user.role!=='tenant'||this.updatingVisits()||this.deletingVisits())return;
    const records=record?this.visitRequests().filter(visit=>visit.id===record.id):this.filteredVisitRequests().filter(visit=>this.selectedVisitIds().has(visit.id));
    const visits=records.filter(visit=>archived?visitCanArchive(visit):visitIsArchived(visit)).slice(0,100);
    if(!visits.length)return;
    this.visitArchiveError.set('');this.visitArchiveConfirmation.set({visits:visits.map(visit=>({...visit})),archived});
  }
  cancelVisitArchive():void{if(!this.updatingVisits()){this.visitArchiveConfirmation.set(null);this.visitArchiveError.set('');}}
  visitDeleteLabels():string[]{const ids=this.visitPendingDeleteIds();return this.visitRequests().filter(visit=>ids.includes(visit.id)).map(visit=>this.visitRoomName(visit)+' · '+visit.boarding_house_name);}
  visitArchiveLabels():string[]{return (this.visitArchiveConfirmation()?.visits||[]).map(visit=>this.visitRoomName(visit)+' · '+visit.boarding_house_name);}
  confirmVisitArchive():void{
    const action=this.visitArchiveConfirmation(),token=this.token,version=this.visitActionVersion;
    if(!action||this.user.role!=='tenant'||this.updatingVisits()||this.deletingVisits())return;
    if(action.visits.some(snapshot=>{
      const current=this.visitRequests().find(visit=>visit.id===snapshot.id);
      return !current||current.status!==snapshot.status||(action.archived?!visitCanArchive(current):!visitIsArchived(current));
    })){this.visitArchiveError.set('A selected visit changed. Close this card and review it again.');return;}
    this.updatingVisits.set(true);this.visitArchiveError.set('');
    this.http.post<{visits:{id:number;tenant_archived_at:string|null}[];archived:boolean}>(this.api+'/visits/mine/archive',{
      confirmAction:true,archived:action.archived,visits:action.visits.map(visit=>({id:visit.id,expectedStatus:visit.status})),
    },{headers:this.headers()}).subscribe({
      next:result=>{
        if(!sameCredentials(token,this.token)||version!==this.visitActionVersion)return;
        this.updatingVisits.set(false);
        if(result.archived!==action.archived||!Array.isArray(result.visits)||result.visits.length!==action.visits.length||
          new Set(result.visits.map(visit=>Number(visit.id))).size!==action.visits.length||
          action.visits.some(visit=>!result.visits.some(row=>Number(row.id)===visit.id&&(action.archived?!!row.tenant_archived_at:row.tenant_archived_at===null)))){
          this.visitArchiveError.set('The update could not be confirmed. Refresh your visit requests before trying again.');this.load();return;
        }
        const stamps=new Map(result.visits.map(visit=>[Number(visit.id),visit.tenant_archived_at]));
        this.visitRequests.update(visits=>visits.map(visit=>stamps.has(visit.id)?{...visit,tenant_archived_at:stamps.get(visit.id)}:visit));
        this.selectedVisitRequest.set(null);this.visitArchiveConfirmation.set(null);this.resetVisitSelection();
        afterNextRender(()=>{if(version===this.visitActionVersion)document.querySelector<HTMLButtonElement>('.tenant-visit-archive-tabs button[aria-pressed="true"]')?.focus({preventScroll:true});},{injector:this.photoInjector});
        this.showNotice(action.visits.length+' visit request'+(action.visits.length===1?'':'s')+(action.archived?' archived. Find them in Archived.':' restored to Active.'),false,'visits');this.load();
      },
      error:error=>{
        if(!sameCredentials(token,this.token)||version!==this.visitActionVersion)return;
        this.updatingVisits.set(false);this.visitArchiveError.set(error.error?.message||'Could not update your visit archive. Nothing was changed.');
        if([404,409].includes(error.status))this.load();
      },
    });
  }
  readonly selectedVisitIds = signal<Set<number>>(new Set());
  readonly updatingVisits = signal(false);
  readonly deletingVisits = signal(false);
  readonly visitPendingDeleteIds = signal<number[]>([]);
  readonly visitDeleteError = signal('');
  readonly visitPendingCancelIds = signal<number[]>([]);
  readonly visitCancelError = signal('');
  private visitActionVersion = 0;
  private visitActionTrigger?: HTMLElement;
  private readonly cancelledVisitIds = new Set<number>();
  private readonly deletedVisitIds = new Set<number>();
  ownerPaymentView: 'history' | 'bills' = 'history';
  ownerPaymentType = 'all';
  paymentSearch = '';
  paymentStatusFilter = 'all';
  paymentMonth = '';
  paymentMethodFilter = 'all';
  paymentPropertyFilter = 'all';
  paymentRoomFilter = 'all';
  readonly users = signal<User[]>([]);
  private readonly seenUserIds = signal<ReadonlySet<string> | null>(null);
  private userNotificationsAccount = '';
  private hasUserDirectorySnapshot = false;
  private markUsersSeenOnLoad = false;
  readonly selectedUserIds = signal<number[]>([]);
  readonly pendingUserDeletion = signal<User[] | null>(null);
  readonly deletingUsers = signal(false);
  readonly checkingUserDeletion = signal(false);
  readonly userDeletionChecked = signal(false);
  readonly userDeletionBlocked = signal(false);
  readonly deactivatingUserId = signal<number | null>(null);
  readonly userDeactivationNotice = signal('');
  readonly userDeletionError = signal('');
  readonly blockedUserDeletions = signal<UserDeletionAccount[]>([]);
  userDeleteAcknowledged = false;
  readonly userActions = signal<{ accounts:User[];kind:'review'|'more';top:number;left:number } | null>(null);
  readonly ownerReview = signal<{ accounts:User[];status:'approved'|'rejected' } | null>(null);
  readonly reviewingOwners = signal(false);
  readonly ownerReviewError = signal('');
  private userActionTrigger?: HTMLElement;
  private userActionTimer?: ReturnType<typeof setTimeout>;
  private ownerReviewVersion = 0;
  userSearchQuery = '';
  readonly accountRole = accountRole;
  userRoleFilter = 'all';
  userVerificationFilter = 'all';
  userAccountFilter = 'all';
  adminPropertySearchQuery = '';
  adminPropertyStatusFilter = 'all';
  adminPropertyBarangayFilter = 'all';
  readonly leases = signal<Lease[]>([]);
  readonly selectedLease = signal<Lease | null>(null);
  readonly requestedTenantLease = signal<Lease | null>(null);
  private pendingTenantLeaseId: number | null = null;
  private tenantLeaseRequest = 0;
  readonly paymentLease = signal<Lease | null>(null);
  readonly confirmingLeaseEnd = signal(false);
  readonly endingLease = signal(false);
  readonly archivingLease = signal(false);
  readonly confirmingLeaseArchive = signal(false);
  readonly leaseArchiveIntent = signal<'archive' | 'restore'>('archive');
  readonly reactivatingLease = signal(false);
  readonly confirmingLeaseReactivate = signal(false);
  readonly editingLease = signal(false);
  readonly savingLease = signal(false);
  readonly leaseBusy = computed(() => this.endingLease() || this.archivingLease() || this.reactivatingLease() || this.savingLease() || this.bookingRecordBusy());
  readonly leaseActionError = signal('');
  leaseEndDateInput = '';
  private leaseDetailsTrigger?: HTMLElement;
  private leaseUiTimer?: ReturnType<typeof setTimeout>;
  private leaseMutationVersion = 0;
  leaseSearchQuery = '';
  leaseStatusFilter = 'all';
  leasePropertyFilter = 'all';
  leaseStartDate = '';
  leaseEndDate = '';
  readonly showConfirmed = signal(false);
  readonly selectedProperty = signal<Property | null>(null);
  readonly adminPropertyMenu = signal<{ property:Property;top:number;left:number } | null>(null);
  readonly adminPropertyAction = signal<{ property:Property;kind:AdminPropertyActionKind } | null>(null);
  readonly adminPropertyDeleteCheck = signal<AdminPropertyDeletionCheck | null>(null);
  readonly checkingAdminProperty = signal(false);
  readonly savingAdminProperty = signal(false);
  readonly adminPropertyError = signal('');
  readonly adminPropertyRejectionReason = signal('');
  readonly failedAdminPropertyImages = signal<ReadonlySet<string>>(new Set());
  adminPropertyDeleteAcknowledged = false;
  private adminPropertyMutationVersion = 0;
  private adminPropertyTimer?: ReturnType<typeof setTimeout>;
  private adminPropertyMenuTrigger?: HTMLElement;
  private adminPropertyDetailsTrigger?: HTMLElement;
  private adminPropertyActionTrigger?: HTMLElement;
  readonly propertyPhotoIndex = signal(0);
  readonly selectedRoom = signal<Room | null>(null);
  readonly roomDescriptionExpanded = signal(false);
  readonly selectedBooking = signal<Booking | null>(null);
  readonly selectedVisitRequest = signal<VisitRequest | null>(null);
  readonly canDeleteBooking = canDeleteBooking;
  readonly canSelectBooking = canSelectBooking;
  readonly bookingRemoval = signal<Booking | null>(null);
  readonly bookingRecordBusy = signal(false);
  readonly selectedBookingIds = signal<Set<number>>(new Set());
  readonly bookingMenuId = signal<number | null>(null);
  readonly desktopBookingMenuPosition = signal<{ left: number; top: number } | null>(null);
  readonly roomPhotoIndex = signal(0);
  readonly selectedAccount = signal<User | null>(null);
  readonly selectedDocument = signal<string | null>(null);
  readonly selectedDocumentLabel = signal('Verification document');
  readonly documentPreviewFailed = signal(false);
  readonly failedAccountImages = signal<ReadonlySet<string>>(new Set());
  private accountDetailsTrigger?: HTMLElement;
  private accountDocumentTrigger?: HTMLElement;
  private accountDetailsTimer?: ReturnType<typeof setTimeout>;
  readonly editingProperty = signal<Property | null>(null);
  readonly editorDecision = signal<EditorDecision | null>(null);
  readonly savingRoom = signal(false);
  readonly roomEditorError = signal('');
  private propertyEditInitial: Record<string, string | number> | null = null;
  private roomEditInitial: Record<string, string | number> | null = null;
  private editorSessionVersion = 0;
  private propertyDraftValues(): Record<string, string | number> {
    return {...this.editPropertyForm, name:this.editPropertyForm.name.trim(), addressLine:this.editPropertyForm.addressLine.trim(), barangay:this.editPropertyForm.barangay.trim()};
  }
  private roomDraftValues(): Record<string, string | number> {
    return {...this.editRoomForm,isPublic:Number(this.editRoomForm.isPublic),reservationFee:Number(this.editReservation.fee),reservationRefundPolicy:this.editReservation.policy,reservationHoldHours:this.editReservation.hours,reservationPolicyNote:this.editReservation.note, roomNumber:this.editRoomForm.roomNumber.trim(), monthlyRate:Number(this.editRoomForm.monthlyRate), capacity:Number(this.editRoomForm.capacity)};
  }
  editorChanges(editor: 'property' | 'room'): string[] {
    const initial = editor === 'property' ? this.propertyEditInitial : this.roomEditInitial;
    if (!initial) return [];
    const current = editor === 'property' ? this.propertyDraftValues() : this.roomDraftValues();
    const labels: Record<string,string> = editor === 'property'
      ? {name:'Property name',description:'Description',addressLine:'Address',barangay:'Barangay',contactNumber:'Contact number',email:'Email',rules:'House rules'}
      : {isPublic:'Listing visibility',roomNumber:'Room number',roomType:'Room type',rentalMode:'Rental setup',description:'Description',monthlyRate:'Monthly rate',depositMonths:'Required deposit (months)',capacity:'Capacity',status:'Status',reservationFee:'Reservation amount',reservationRefundPolicy:'Cancellation policy',reservationHoldHours:'Payment window',reservationPolicyNote:'Reservation policy details'};
    const changes = Object.keys(labels).filter(key => current[key] !== initial[key]).map(key => labels[key]);
    if (editor === 'property' ? this.propertyPhotosChanged() || this.readingPropertyPhotos() : this.removedRoomPhotoUrls.length || this.editRoomPhotos.length || this.editRoomPhotoPreviews.length) changes.push('Photos');
    return changes;
  }
  canSubmitPropertyEdit(): boolean { return this.editingProperty()?.status === 'rejected' || this.propertyHasChanges(); }
  propertyHasChanges(): boolean { return !!this.editingProperty() && this.editorChanges('property').length > 0; }
  legacyRoomDeposit(): boolean { const room=this.editingRoom(); return !!room && depositMonthsFor(room) === null; }
  roomHasChanges(): boolean { return !!this.editingRoom() && this.editorChanges('room').length > 0; }
  cancelEditorDecision(): void {
    if (this.savingProperty() || this.savingRoom()) return;
    const editor = this.editorDecision()?.editor;
    this.editorDecision.set(null); this.confirmingPropertySave.set(false); this.confirmingRoomSave.set(false);
    if (editor === 'property') this.queuePropertyEditorFocus('.property-editor-footer button');
    else this.focusRoomDetailsControl('.room-editor-footer button');
  }
  confirmEditorDecision(): void {
    const decision = this.editorDecision(); if (!decision || this.savingProperty() || this.savingRoom()) return;
    if (decision.action === 'discard') {
      if (decision.editor === 'property') this.closePropertyEditor(true); else this.closeRoomEditor(true);
    } else if (decision.editor === 'property') this.savePropertyChanges(); else this.saveRoomChanges();
  }
  @HostListener('window:beforeunload', ['$event'])
  protectEditorDraft(event: BeforeUnloadEvent): void {
    if (this.propertyHasChanges() || this.roomHasChanges() || this.savingProperty() || this.savingRoom()) { event.preventDefault(); event.returnValue = ''; }
  }
  readonly editPropertyPhotos = signal<string[]>([]);
  readonly propertyEditorError = signal('');
  readonly readingPropertyPhotos = signal(false);
  readonly savingProperty = signal(false);
  private propertyPhotoReadVersion = 0;
  private propertyEditorUiTimer?: ReturnType<typeof setTimeout>;
  private propertyEditorTrigger?: HTMLElement;
  readonly editingRoom = signal<Room | null>(null);
  readonly roomPendingDelete = signal<Room | null>(null);
  readonly checkingRoomDelete = signal(false);
  readonly deletingRoom = signal(false);
  readonly roomDeleteError = signal('');
  readonly roomDeleteCheck = signal<{canDelete:boolean;occupants:number;linkedRecordCounts:Record<string,number>} | null>(null);
  readonly roomDeleteLinks = computed(() => Object.entries(this.roomDeleteCheck()?.linkedRecordCounts ?? {}).filter(([,count]) => Number(count)>0).map(([label,count]) => ({label,count:Number(count)})));
  private roomDeleteRequestVersion = 0;
  private ownerRoomDeleteVersion = 0;
  private roomDeleteTrigger?: HTMLElement;
  private ownerRoomDetailsTrigger?: HTMLElement;
  private ownerRoomDetailsTimer?: ReturnType<typeof setTimeout>;
  readonly propertyPendingDelete = signal<Property | null>(null);
  readonly deletingProperty = signal(false);
  readonly propertyDeleteError = signal('');
  readonly checkingPropertyDelete=signal(false);
  readonly propertyDeleteCheck=signal<{property:Partial<Property>;canDelete:boolean;linkedRecordCounts:Record<string,number|string>}|null>(null);
  readonly ownerPropertyDeleteLinks=computed(()=>Object.entries(this.propertyDeleteCheck()?.linkedRecordCounts??{}).filter(([,count])=>Number(count)>0).map(([label,count])=>({label,count:Number(count)})));
  readonly ownerPropertyAvailabilityChange=signal<{property:Property;active:boolean}|null>(null);
  readonly changingOwnerPropertyAvailability=signal(false);
  readonly ownerPropertyAvailabilityError=signal('');
  private ownerPropertyAvailabilityVersion=0;
  private ownerPropertyDeleteVersion = 0;
  private ownerPropertyDeleteTrigger?: HTMLElement;
  private ownerPropertyDeleteTimer?: ReturnType<typeof setTimeout>;
  readonly confirmingRoomSave = signal(false);
  readonly roomSuccessMessage = signal('');
  private roomSuccessTimer?: ReturnType<typeof setTimeout>;
  private stopAutoRefresh?: () => void;
  private pendingRefreshRequests = 0;
  private refreshSession = 0;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  readonly confirmingPropertySave = signal(false);
  readonly propertySuccessMessage = signal('');
  private propertySuccessTimer?: ReturnType<typeof setTimeout>;
  editPropertyForm = {
    name: '',
    description: '',
    addressLine: '',
    barangay: '',
    municipality: 'Kalibo',
    province: 'Aklan',
    contactNumber: '',
    email: '',
    rules: '',
  };
  readonly showAddPropertyCard = signal(false);
  roomPhotos: File[] = [];
  roomPhotoPreviews: string[] = [];
  editRoomPhotos: File[] = [];
  editRoomPhotoPreviews: string[] = [];
  removedRoomPhotoUrls: string[] = [];
  readonly roomCreateStep = signal(1);
  readonly roomCreateStepLabels = ['Room details','Pricing','Photos & review'];
  readonly showAddRoomCard = signal(false);
  readonly confirmingAddRoomClose = signal(false);
  readonly addingRoom = signal(false);
  readonly readingRoomPhotos=signal(false);
  readonly roomPhotoUploadProgress=signal({completed:0,total:0});
  private roomPhotoSelectionVersion=0;
  readonly roomCreationError = signal('');
  private readonly roomPhotoWarning = transientMessage();
  get roomPhotoError(): string { return this.roomPhotoWarning(); }
  set roomPhotoError(message: string) { this.roomPhotoWarning.set(message); }
  private roomCreationVersion = 0;
  roomForm = this.emptyNewRoomForm();
  editRoomForm = {
    isPublic:true,
    depositMonths: '0',
    roomNumber: '',
    roomType: 'single',
    rentalMode: 'per_slot',
    description: '',
    monthlyRate: '',
    capacity: '1',
    status: 'available',
  };

  constructor() {
    effect(()=>{const tab=this.page();this.activity.alerts();if(this.activity.serverBacked())untracked(()=>this.activity.seeTab(tab));});
    effect(()=>{
      this.sidebarBadges.account();
      const chats=this.messaging.conversations(),active=this.page()==='messages';
      untracked(()=>this.sidebarBadges.observeMessages(chats,active));
    });
  }
  ngOnChanges(changes: SimpleChanges): void {
    changes = sessionInputChanges(changes, this.token, this.user)!;
    if (changes['token'] || changes['user']) {
      this.ownerMessage.set(null);
      this.requestReviewVersion++;this.requestReview.set(null);this.savingRequestReview.set(false);this.requestReviewError.set('');
      this.editorSessionVersion++; this.editorDecision.set(null); this.editingProperty.set(null); this.editingRoom.set(null);
      this.savingProperty.set(false); this.savingRoom.set(false); this.propertyEditInitial = this.roomEditInitial = null;
      this.propertyPhotoReadVersion++; this.readingPropertyPhotos.set(false);
      this.ownerPhotoViewer?.closeViewer(); this.ownerPhotos.set(null);
      this.sidebarBadges.restore(`${this.user.role}:${this.user.id}`);
      this.activity.restore(`${this.user.role}:${this.user.id}`);
      this.refreshSession++; this.pendingRefreshRequests = 0; this.loadingSources.set({}); this.settledSources.set({});
      this.maintenanceActivityRequest++; this.maintenanceRequests.set([]); this.requestedMaintenanceRecord.set(null);
      this.pendingTenantLeaseId = null; this.requestedTenantLease.set(null); this.requestedSupportRecord.set(null);
      this.ownerRoomFilters.set(defaultRoomInventoryFilters());
      this.selectedRoom.set(null); if (this.ownerRoomDetailsTimer) clearTimeout(this.ownerRoomDetailsTimer);
      this.roomDeleteRequestVersion++; this.ownerRoomDeleteVersion++; this.roomPendingDelete.set(null); this.deletingRoom.set(false); this.checkingRoomDelete.set(false); this.roomDeleteCheck.set(null); this.roomDeleteError.set('');
      this.ownerPropertyDeleteVersion++; this.propertyPendingDelete.set(null); this.deletingProperty.set(false); this.propertyDeleteError.set(''); this.checkingPropertyDelete.set(false); this.propertyDeleteCheck.set(null); this.ownerPropertyAvailabilityVersion++; this.ownerPropertyAvailabilityChange.set(null); this.changingOwnerPropertyAvailability.set(false); this.ownerPropertyAvailabilityError.set('');
      if (this.ownerPropertyDeleteTimer) clearTimeout(this.ownerPropertyDeleteTimer);
      this.restoreOwnerRecordViews();
      this.restoreAdminPropertyView();
      this.roomCreationVersion++; this.addingRoom.set(false); this.resetNewRoomDraft(); this.showAddRoomCard.set(false);
      this.adminOverviewVersion++; this.adminOverviewRequest = 0; this.adminOverviewApplied = { users:0,properties:0 }; this.adminOverviewSources.set({ users:'loading',properties:'loading' }); this.adminOverviewRefreshing.set(false); this.adminOverviewUpdatedAt.set(null);
      this.ownerOverviewSources.set({});
      this.adminPropertyMutationVersion++; this.adminPropertyMenu.set(null); this.adminPropertyAction.set(null); this.adminPropertyDeleteCheck.set(null); this.savingAdminProperty.set(false); this.checkingAdminProperty.set(false); this.adminPropertyError.set(''); this.adminPropertyDeleteAcknowledged = false; this.selectedProperty.set(null);
      this.adminPropertySearchQuery = ''; this.adminPropertyStatusFilter = this.adminPropertyBarangayFilter = 'all';
      if (this.adminPropertyTimer) clearTimeout(this.adminPropertyTimer);
      this.selectedAccount.set(null); this.selectedDocument.set(null); this.failedAccountImages.set(new Set()); this.documentPreviewFailed.set(false);
      if (this.accountDetailsTimer) clearTimeout(this.accountDetailsTimer);
      this.resetUserNotifications();
      this.ownerReviewVersion++; this.selectedUserIds.set([]); this.userActions.set(null); this.ownerReview.set(null); this.reviewingOwners.set(false); this.ownerReviewError.set('');
      this.pendingUserDeletion.set(null); this.deletingUsers.set(false); this.userDeletionError.set(''); this.blockedUserDeletions.set([]); this.userDeleteAcknowledged = false;
      this.checkingUserDeletion.set(false); this.userDeletionChecked.set(false); this.userDeletionBlocked.set(false); this.deactivatingUserId.set(null); this.userDeactivationNotice.set('');
      this.rentReminderLoadVersion++; this.seenRentReminderKeys.clear();this.highlightedUtilityCharge.set(null);
      this.rentReminders.set([]); this.rentReminderError.set(''); this.requestedRentPayment.set(null); this.requestedDepositPayment.set(null);
      this.selectedPayment.set(null);
      this.leaseMutationVersion++;
      this.selectedBookingIds.set(new Set()); this.selectedBooking.set(null); this.bookingRemoval.set(null); this.bookingRecordBusy.set(false);
      this.selectedLease.set(null);
      this.paymentLease.set(null);
      this.endingLease.set(false);
      this.archivingLease.set(false);
      this.confirmingLeaseArchive.set(false);
      this.reactivatingLease.set(false);
      this.confirmingLeaseReactivate.set(false);
      this.editingLease.set(false);
      this.savingLease.set(false);
      this.confirmingLeaseEnd.set(false);
      this.leaseActionError.set('');
      this.deletedVisitIds.clear();
      this.visitArchiveView.set('active');this.visitArchiveConfirmation.set(null);this.visitArchiveError.set('');
      this.visitActionVersion++; this.cancelledVisitIds.clear(); this.visitPendingCancelIds.set([]); this.visitCancelError.set(''); this.updatingVisits.set(false);
      this.visitPendingDeleteIds.set([]);
      this.visitDeleteError.set('');
      this.deletingVisits.set(false);
      this.resetVisitSelection();
      this.closeNotice();
    }
    if (changes['token'] && this.token) this.load();
  }

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      const tab = params.get('tab');
      const allowedTabs = this.nav().map((item) => item.id);
      this.page.set(tab && allowedTabs.includes(tab) ? tab : 'overview');
      this.markSidebarSeen(this.page());
      if (this.page() === 'users') this.markUsersAsSeen();
      else this.markUsersSeenOnLoad = false;
      if (this.page() !== 'rooms' && this.showAddRoomCard() && !this.addingRoom()) this.finishCloseAddRoom();
      if (this.page() !== 'maintenance') this.requestedMaintenanceRecord.set(null);
      if (this.page() !== 'support') this.requestedSupportRecord.set(null);
      if (this.page() !== 'leases') this.closeLeaseDetails();
      else if (this.token && this.user.role === 'tenant' && this.settledSources()['leases'] && !this.loadingSources()['leases'] && !this.requestedTenantLease()) {
        this.load(new Set(['leases', 'rentReminders']));
      }
      if (this.page() !== 'payments') this.paymentLease.set(null);
      if (this.page() !== 'payments') this.selectedPayment.set(null);
      if (this.page() !== 'payments') {this.requestedRentPayment.set(null);this.requestedDepositPayment.set(null);}
      this.mobileNavigationOpen.set(false);
    });
    this.startAutoRefresh();
  }

  ngOnDestroy(): void {
    this.requestReviewVersion++;
    this.refreshSession++; this.pendingRefreshRequests = 0; this.loadingSources.set({}); this.settledSources.set({});
    this.maintenanceActivityRequest++;
    this.editorSessionVersion++;
    this.visitActionVersion++;
    if (this.ownerRoomDetailsTimer) clearTimeout(this.ownerRoomDetailsTimer);
    this.ownerPropertyAvailabilityVersion++; this.ownerPropertyDeleteVersion++; if (this.ownerPropertyDeleteTimer) clearTimeout(this.ownerPropertyDeleteTimer);
    this.roomCreationVersion++;
    this.resetNewRoomDraft();
    this.adminOverviewVersion++;
    this.adminPropertyMutationVersion++; if (this.adminPropertyTimer) clearTimeout(this.adminPropertyTimer);
    if (this.accountDetailsTimer) clearTimeout(this.accountDetailsTimer);
    this.ownerReviewVersion++; if (this.userActionTimer) clearTimeout(this.userActionTimer);
    this.rentReminderLoadVersion++;
    this.leaseMutationVersion++;
    if (this.leaseUiTimer) clearTimeout(this.leaseUiTimer);
    this.propertyPhotoReadVersion++;
    if (this.propertyEditorUiTimer) clearTimeout(this.propertyEditorUiTimer);
    if (this.propertySuccessTimer) clearTimeout(this.propertySuccessTimer);
    this.stopAutoRefresh?.();
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
  }

  private startAutoRefresh(): void {
    this.stopAutoRefresh?.();
    this.stopAutoRefresh = automaticRefresh(() => {
      if (this.token && this.pendingRefreshRequests === 0) this.refreshPolicy.poll(this.token,keys=>this.load(keys));
    });
  }
  private trackRefresh<T>(request: Observable<T>, source?: string): Observable<T> {
    const session = this.refreshSession;
    this.pendingRefreshRequests++;
    if (source) this.loadingSources.update(counts => ({...counts, [source]: (counts[source] || 0) + 1}));
    return request.pipe(timeout(15_000), finalize(() => {
      if (session === this.refreshSession) {
        this.pendingRefreshRequests = Math.max(0, this.pendingRefreshRequests - 1);
        if (source) {
          this.loadingSources.update(counts => ({...counts, [source]: Math.max(0, (counts[source] || 0) - 1)}));
          if (!this.loadingSources()[source]) this.settledSources.update(ready => ({...ready, [source]: true}));
        }
      }
    }), takeUntilDestroyed(this.dataDestroyRef));
  }

  go(page: string): void {
    if (this.user.role === 'admin' && !this.nav().some(item => item.id === page)) page = 'overview';
    this.markSidebarSeen(page);
    if (page === 'users') this.markUsersAsSeen();
    else this.markUsersSeenOnLoad = false;
    if (page !== 'payments') {this.requestedRentPayment.set(null);this.requestedDepositPayment.set(null);}
    if (page !== 'payments') this.selectedPayment.set(null);
    if (page !== 'leases') this.closeLeaseDetails();
    if (page !== 'payments') this.paymentLease.set(null);
    this.mobileNavigationOpen.set(false);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: page === 'overview' ? {} : { tab: page },
      queryParamsHandling: page === 'overview' ? '' : 'merge',
    });
  }
  closeMobileNavigation(): void {
    this.mobileNavigationOpen.set(false);
    this.sidebar?.focusToggle();
  }
  @HostListener('document:keydown.escape')
  onNavigationEscape(): void {
    if (this.editorDecision()) { this.cancelEditorDecision(); return; }
    if (this.visitPendingCancelIds().length) { this.cancelVisitCancellation(); return; }
    if (this.visitPendingDeleteIds().length) { this.cancelVisitDelete(); return; }
    if (this.roomPendingDelete()) { this.cancelRoomDelete(); return; }
    if (this.propertyPendingDelete()) { this.cancelPropertyDelete(); return; }
    if (this.selectedDocument()) { this.closeDocument(); return; }
    if (this.showAddRoomCard()) { this.closeAddRoom(); return; }
    if (this.editingRoom()) { if (this.confirmingRoomSave()) this.cancelRoomSave(); else this.closeRoomEditor(); return; }
    if (this.user.role === 'owner' && (this.selectedRoom() || this.selectedProperty())) { this.closeDetails(); return; }
    if (this.adminPropertyAction()) { this.cancelAdminPropertyAction(); return; }
    if (this.adminPropertyMenu()) { this.closeAdminPropertyMenu(true); return; }
    if (this.user.role === 'admin' && this.selectedProperty()) { this.closeDetails(); return; }
    if (this.selectedAccount()) { this.closeAccountDetails(); return; }
    if (this.pendingUserDeletion()) { this.cancelUserDeletion(); return; }
    if (this.ownerReview()) { this.cancelOwnerReview(); return; }
    if (this.userActions()) { this.closeUserActions(true); return; }
    if (this.selectedLease()) {
      if (this.editingLease()) this.cancelLeaseEdit();
      else if (this.confirmingLeaseReactivate()) this.cancelLeaseReactivate();
      else if (this.confirmingLeaseArchive()) this.cancelLeaseArchive();
      else if (this.confirmingLeaseEnd()) this.cancelLeaseEnd();
      else this.closeLeaseDetails();
      return;
    }
    if (this.editingProperty()) { this.closePropertyEditor(); return; }
    if (this.mobileNavigationOpen()) this.closeMobileNavigation();
    const menuId = this.bookingMenuId();
    if (menuId !== null) {
      const desktop = this.desktopBookingMenuPosition() !== null;
      this.bookingMenuId.set(null);
      this.desktopBookingMenuPosition.set(null);
      const toggle = document.getElementById(`${desktop ? 'booking-table-actions' : 'booking-card-actions'}-${menuId}`);
      if (toggle?.getClientRects().length) toggle.focus();
    }
  }
  @HostListener('document:keydown', ['$event'])
  trapPropertyEditorFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.editingProperty()) return;
    const card = document.querySelector('.property-edit-card');
    const controls = [...(card?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])].filter(control => control.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (!first || !last) return;
    if (!card?.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
  @HostListener('document:click')
  closeBookingMenuOnOutsideClick(): void { this.bookingMenuId.set(null); this.desktopBookingMenuPosition.set(null); this.closeUserActions(); this.closeAdminPropertyMenu(); }
  @HostListener('window:resize')
  onViewportResize(): void {
    this.closeDesktopBookingMenu();
    this.closeAdminPropertyMenu();
    this.closeUserActions();
    if (this.mobileNavigationOpen() && window.matchMedia('(min-width: 851px)').matches) {
      this.mobileNavigationOpen.set(false);
    }
  }
  nav(): { id: string; label: string; icon: string }[] {
    const supportItem = {id:'support',label:'Support',icon:'?'};
    const base = [{ id: 'overview', label: 'Overview', icon: '▦' }];
    if (this.user.role === 'tenant')
      return [
        ...base,
        { id: 'messages', label: 'Messages', icon: '✉' },
        { id: 'visits', label: 'My visit requests', icon: '◷' },
        { id: 'saved', label: 'Saved rooms', icon: '♡' },
        { id: 'bookings', label: 'My bookings', icon: '◷' },
        { id: 'payments', label: 'Payments', icon: '₱' }, { id: 'leases', label: 'Leases', icon: '▣' },
        { id: 'maintenance', label: 'Maintenance', icon: '⚒' },
        supportItem,
      ];
    if (this.user.role === 'guest') return base;
    if (this.user.role === 'owner')
      return [
        ...base,
        { id: 'messages', label: 'Messages', icon: '✉' },
        { id: 'visits', label: 'Visit requests', icon: '◷' },
        { id: 'properties', label: 'Properties', icon: '⌂' },
        { id: 'rooms', label: 'Rooms', icon: '▤' },
        { id: 'bookings', label: 'Bookings', icon: '◷' },
        { id: 'payments', label: 'Payments', icon: '₱' }, { id: 'leases', label: 'Leases', icon: '▣' },
        { id: 'maintenance', label: 'Maintenance', icon: '⚒' },
        { id: 'reviews', label: 'Reviews', icon: '★' },
        { id: 'reports', label: 'Reports', icon: '▥' },
        supportItem,
      ];
    return [
      ...base,
      { id: 'users', label: 'Users', icon: '♙' },
      { id: 'properties', label: 'Properties', icon: '⌂' },
      supportItem,
      { id: 'reviews', label: 'Review reports', icon: '★' },
      { id: 'system-logs', label: 'System logs', icon: '≡' },
    ];
  }
  sidebarItems(): DashboardNavItem[] { return this.nav().map(item => ({...item,count:this.sidebarCount(item.id)})); }
  filterSummary(kind: 'visits' | 'bookings' | 'leases' | 'payments' | 'users' | 'properties'): string {
    const label = (value: string) => value === 'all' ? 'All' : value.replaceAll('_', ' ');
    let parts: string[];
    let query = '';
    if (kind === 'visits') {
      const property = this.visitFilterProperties().find((item) => Number(item.id) === Number(this.visitPropertyFilter));
      parts = [`Property: ${property?.name || 'All'}`, `Status: ${label(this.visitStatusFilter)}`];
      query = this.visitSearchQuery;
    } else if (kind === 'bookings' || kind === 'leases') {
      const isBooking = kind === 'bookings';
      parts = [`Property: ${label(isBooking ? this.bookingPropertyFilter : this.leasePropertyFilter)}`, `Status: ${label(isBooking ? this.bookingStatusFilter : this.leaseStatusFilter)}`];
      query = isBooking ? this.bookingSearchQuery : this.leaseSearchQuery;
      const start = isBooking ? this.bookingStartDate : this.leaseStartDate;
      const end = isBooking ? this.bookingEndDate : this.leaseEndDate;
      if (isBooking) parts.push(`Move-in: ${this.bookingDateFilter === 'custom' ? `${start || 'Any'} to ${end || 'Any'}` : this.bookingDateFilterLabel()}`);
      else if (start || end) parts.push(`Dates: ${start || 'Any'} to ${end || 'Any'}`);
    } else if (kind === 'payments') {
      parts = [`Property: ${label(this.paymentPropertyFilter)}`, `Method: ${label(this.paymentMethodFilter)}`, `Room: ${label(this.paymentRoomFilter)}`];
      if (this.paymentLease()) parts.unshift(this.paymentLease()!.public_reference || 'Lease record');
      if (this.paymentMonth) parts.push(`Month: ${this.paymentMonth}`);
    } else if (kind === 'properties') {
      const status = ({ all:'All',pending:'Pending review',approved:'Active',suspended:'Inactive' } as Record<string,string>)[this.adminPropertyStatusFilter] || this.adminPropertyStatusFilter;
      const barangay = this.adminPropertyBarangays().find(item => item.value === this.adminPropertyBarangayFilter)?.label || 'All';
      parts = [`Status: ${status}`, `Barangay: ${barangay}`];
      query = this.adminPropertySearchQuery;
    } else {
      parts = [`Role: ${label(this.userRoleFilter)}`, `Verification: ${label(this.userVerificationFilter)}`, `Account: ${label(this.userAccountFilter)}`];
      query = this.userSearchQuery;
    }
    if (query.trim()) parts.push(`Search: ${query.trim()}`);
    return parts.join(' / ');
  }
  resetFilters(kind: 'visits' | 'bookings' | 'leases' | 'payments' | 'users' | 'properties'): void {
    if (kind === 'visits') { this.visitPropertyFilter = this.visitStatusFilter = 'all'; this.visitSearchQuery = ''; this.resetVisitSelection(); }
    if (kind === 'bookings') { this.bookingPropertyFilter = this.bookingStatusFilter = 'all'; this.bookingDateFilter = 'all'; this.bookingSearchQuery = this.bookingStartDate = this.bookingEndDate = ''; }
    if (kind === 'leases') { this.leasePropertyFilter = this.leaseStatusFilter = 'all'; this.leaseSearchQuery = this.leaseStartDate = this.leaseEndDate = ''; }
    if (kind === 'payments') { this.paymentSearch = ''; this.paymentStatusFilter = this.ownerPaymentType = 'all'; this.paymentPropertyFilter = this.paymentMethodFilter = this.paymentRoomFilter = 'all'; this.paymentMonth = ''; this.paymentLease.set(null); }
    if (kind === 'users') { this.userRoleFilter = this.userVerificationFilter = this.userAccountFilter = 'all'; this.userSearchQuery = ''; this.onUserFiltersChanged(); }
    if (kind === 'properties') { this.adminPropertySearchQuery = ''; this.adminPropertyStatusFilter = this.adminPropertyBarangayFilter = 'all'; this.onAdminPropertyFiltersChanged(); }
  }
  filteredOwnerBookings(): Booking[] {
    const query = this.bookingSearchQuery.trim().toLowerCase();
    const { start, end } = this.bookingDateRange();
    return this.bookings().filter((booking) => {
      const text = `${booking.booking_reference} ${booking.tenant_name ?? ''} ${booking.tenant_email ?? ''} ${booking.tenant_phone ?? ''} ${booking.boarding_house_name} ${booking.room_number}`.toLowerCase();
      const matchesQuery = !query || text.includes(query);
      const matchesStatus = this.bookingStatusFilter === 'all' || booking.status === this.bookingStatusFilter;
      const matchesProperty = this.bookingPropertyFilter === 'all' || booking.boarding_house_name === this.bookingPropertyFilter;
      const bookingDate = booking.move_in_date?.slice(0, 10);
      return matchesQuery && matchesStatus && matchesProperty && (!start || bookingDate >= start) && (!end || bookingDate <= end);
    });
  }
  bookingDateFilterLabel(): string {
    return ({ this_week: 'Moving In: This Week', next_week: 'Moving In: Next Week', this_month: 'Moving In: This Month', next_month: 'Moving In: Next Month', all: 'All move in dates', custom: 'Custom Range' } as Record<string, string>)[this.bookingDateFilter] || 'All move in dates';
  }
  bookingDateRange(today = new Date()): { start: string; end: string } {
    // Use local calendar dates, not UTC, so midnight and month boundaries stay correct.
    const format = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const year = today.getFullYear(), month = today.getMonth(), day = today.getDate();
    if (this.bookingDateFilter === 'custom') return { start: this.bookingStartDate, end: this.bookingEndDate };
    if (this.bookingDateFilter === 'all') return { start: '', end: '' };
    if (this.bookingDateFilter === 'this_week' || this.bookingDateFilter === 'next_week') {
      const monday = day - (today.getDay() + 6) % 7 + (this.bookingDateFilter === 'next_week' ? 7 : 0);
      return { start: format(new Date(year, month, monday)), end: format(new Date(year, month, monday + 6)) };
    }
    if (this.bookingDateFilter === 'this_month' || this.bookingDateFilter === 'next_month') {
      const targetMonth = month + (this.bookingDateFilter === 'next_month' ? 1 : 0);
      return { start: format(new Date(year, targetMonth, 1)), end: format(new Date(year, targetMonth + 1, 0)) };
    }
    return { start: '', end: '' };
  }
  bookingCustomRangeInvalid(): boolean {
    return this.bookingDateFilter === 'custom' && !!this.bookingStartDate && !!this.bookingEndDate && this.bookingStartDate > this.bookingEndDate;
  }
  filteredOwnerLeases(): Lease[] {
    const query = this.leaseSearchQuery.trim().toLowerCase();
    return this.leases().filter((lease) => {
      const text = `${lease.tenant_name ?? ''} ${lease.tenant_email ?? ''} ${lease.tenant_phone ?? ''} ${lease.booking_reference ?? ''} ${lease.public_reference ?? ''} ${lease.boarding_house_name} ${lease.room_number}`.toLowerCase();
      return (!query || text.includes(query)) && (this.leaseStatusFilter === 'all' || lease.status === this.leaseStatusFilter) && (this.leasePropertyFilter === 'all' || lease.boarding_house_name === this.leasePropertyFilter) && (!this.leaseStartDate || lease.start_date.slice(0, 10) >= this.leaseStartDate) && (!this.leaseEndDate || lease.start_date.slice(0, 10) <= this.leaseEndDate);
    });
  }
  filteredVisitRequests(): VisitRequest[] {
    const query = this.visitSearchQuery.trim().toLowerCase();
    return this.visitRequests().filter((visit) => {
      const text = `${visit.tenant_name ?? ''} ${visit.tenant_email ?? ''} ${visit.owner_name ?? ''} ${visit.owner_email ?? ''} ${visit.boarding_house_name} ${visit.room_number}`.toLowerCase();
      return (this.user.role !== 'tenant' || visitIsArchived(visit) === (this.visitArchiveView() === 'archived')) && (!query || text.includes(query)) &&
        (this.visitStatusFilter === 'all' || visit.status === this.visitStatusFilter) &&
        (this.visitPropertyFilter === 'all' || String(visit.boarding_house_id) === this.visitPropertyFilter);
    });
  }
  visitStatusCount(status: string): number {
    return this.visitRequests().filter((visit) => visit.status === status).length;
  }
  visitFilterProperties(): { id: number; name: string }[] {
    if (this.user.role === 'owner') return this.properties().map((property) => ({ id: property.id, name: property.name }));
    const properties = new Map<number, { id: number; name: string }>();
    for (const visit of this.visitRequests()) {
      const id = Number(visit.boarding_house_id);
      if (id > 0) properties.set(id, { id, name: visit.boarding_house_name });
    }
    return [...properties.values()];
  }
  visitRoomName(visit: VisitRequest): string { return /^(room|bedspace)\b/i.test(visit.room_number)?visit.room_number:'Room '+visit.room_number; }
  visitDateTime(visit: VisitRequest): string {
    const date = visit.confirmed_visit_date ?? visit.preferred_visit_date;
    const time = visit.confirmed_visit_time ?? visit.preferred_visit_time;
    return date && time
      ? `${date.slice(0, 10)}T${time}`
      : visit.created_at;
  }
  visitInitials(visit: VisitRequest): string {
    return (visit.tenant_name || 'Tenant').trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }
  canSelectVisit(visit: VisitRequest): boolean { return this.user.role !== 'tenant' || (this.visitArchiveView()==='archived'?visitIsArchived(visit):!visitIsArchived(visit)&&(visit.status==='pending'||['declined','cancelled'].includes(visit.status)||visitCanArchive(visit))); }
  selectableVisits(): VisitRequest[] { return this.filteredVisitRequests().filter(visit => this.canSelectVisit(visit)); }
  canDeleteVisit(visit: VisitRequest): boolean {
    return this.user.role === 'owner' ? ownerCanDeleteVisit(visit) : this.user.role === 'tenant' && ['declined', 'cancelled'].includes(visit.status);
  }
  selectedDeletableVisitIds(record?: VisitRequest): number[] {
    return this.visitRequests().filter(visit => (record ? record.id === visit.id : this.selectedVisitIds().has(visit.id)) && this.canDeleteVisit(visit)).map(visit => visit.id);
  }
  selectedPendingVisitIds(): number[] { return this.visitRequests().filter((visit) => visit.status === 'pending' && this.selectedVisitIds().has(visit.id)).map((visit) => visit.id); }
  resetVisitSelection(): void { this.selectedVisitIds.set(new Set()); }
  toggleVisitSelection(id: number): void {
    if (this.updatingVisits() || this.deletingVisits() || !this.visitRequests().some((visit) => visit.id === id && this.canSelectVisit(visit))) return;
    const selected = new Set(this.selectedVisitIds());
    if (!selected.has(id) && selected.size >= 100) return;
    selected.has(id) ? selected.delete(id) : selected.add(id);
    this.selectedVisitIds.set(selected);
  }
  allVisibleVisitsSelected(): boolean {
    const visits = this.selectableVisits();
    return visits.length > 0 && visits.every((visit) => this.selectedVisitIds().has(visit.id));
  }
  someVisibleVisitsSelected(): boolean {
    return this.selectableVisits().some((visit) => this.selectedVisitIds().has(visit.id)) && !this.allVisibleVisitsSelected();
  }
  toggleAllVisitSelections(): void {
    if (this.updatingVisits() || this.deletingVisits()) return;
    this.selectedVisitIds.set(this.allVisibleVisitsSelected() ? new Set() : new Set(this.selectableVisits().slice(0, 100).map((visit) => visit.id)));
  }
  updateVisitStatus(ids: number[], status: 'approved' | 'declined'): void {
    if(!['owner','admin'].includes(this.user.role)||this.savingRequestReview()||this.updatingVisits()||this.deletingVisits()||!ids.length||ids.length>100)return;
    const eligible = this.visitRequests().filter(row => ids.includes(Number(row.id)) && row.status === 'pending');
    if (status === 'approved' && eligible.some(row => row.schedule_conflict || row.visit_proposal_id)) {
      this.showNotice('Review the selected visits with a schedule conflict or a proposed time.', true, 'visits');
      return;
    }
    if(!eligible.length)return;
    this.requestReviewError.set('');this.requestReview.set({kind:'visit',ids:eligible.map(row=>Number(row.id)),status,records:eligible.map(row=>(row.tenant_name||'Tenant')+' · '+(row.boarding_house_name||'Property')+' · '+(/^(room|bedspace)\b/i.test(row.room_number)?row.room_number:'Room '+row.room_number))});
  }
  approveSelectedVisits(): void { this.updateVisitStatus(this.selectedPendingVisitIds(), 'approved'); }
  private focusVisitAction(selector: string): void {
    this.visitActionTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const version = this.visitActionVersion;
    setTimeout(() => { if (version === this.visitActionVersion) document.querySelector<HTMLElement>(selector)?.focus(); });
  }
  private restoreVisitAction(): void {
    const trigger = this.visitActionTrigger, version = this.visitActionVersion;
    setTimeout(() => { if (version === this.visitActionVersion && trigger?.isConnected) trigger.focus(); });
  }
  requestSelectedVisitsCancel(record?: VisitRequest): void {
    if (this.user.role !== 'tenant' || this.updatingVisits() || this.deletingVisits()) return;
    const ids = record ? this.visitRequests().filter(visit => visit.id === record.id && visit.status === 'pending').map(visit => visit.id) : this.selectedPendingVisitIds(); if (!ids.length) return;
    this.visitCancelError.set(''); this.visitPendingCancelIds.set(ids); this.focusVisitAction('.visit-cancel-keep');
  }
  cancelVisitCancellation(): void {
    if (this.updatingVisits()) return;
    this.visitPendingCancelIds.set([]); this.visitCancelError.set(''); this.restoreVisitAction();
  }
  confirmVisitCancellation(): void {
    const ids = this.visitPendingCancelIds();
    if (this.user.role !== 'tenant' || !ids.length || this.updatingVisits() || this.deletingVisits()) return;
    const version = this.visitActionVersion, token = this.token;
    this.updatingVisits.set(true); this.visitCancelError.set('');
    this.http.post<VisitRequest[]>(`${this.api}/visits/mine/cancel`, { ids, confirmAction: true }, { headers: this.headers() }).subscribe({
      next: rows => {
        if (version !== this.visitActionVersion || !sameCredentials(token, this.token)) return;
        const cancelled = new Set(rows.map(row => Number(row.id))); cancelled.forEach(id => this.cancelledVisitIds.add(id));
        this.visitRequests.update(visits => visits.map(visit => cancelled.has(visit.id) ? {...visit, status: 'cancelled'} : visit));
        this.selectedVisitRequest.update(visit => visit && cancelled.has(visit.id) ? {...visit, status: 'cancelled'} : visit);
        this.resetVisitSelection(); this.visitPendingCancelIds.set([]); this.updatingVisits.set(false);
        this.showNotice(`${cancelled.size} visit request${cancelled.size === 1 ? '' : 's'} cancelled. History was kept.`, false, 'visits'); this.load();
      },
      error: error => {
        if (version !== this.visitActionVersion || !sameCredentials(token, this.token)) return;
        this.updatingVisits.set(false); this.visitCancelError.set(error.error?.message ?? 'Could not cancel requests. Please try again.');
        if (error.status === 409) this.load();
      },
    });
  }
  requestSelectedVisitsDelete(record?: VisitRequest): void {
    if (this.updatingVisits() || this.deletingVisits() || !['owner', 'tenant'].includes(this.user.role)) return;
    const ids = this.selectedDeletableVisitIds(record);
    if (!ids.length) return;
    this.visitDeleteError.set('');
    this.visitPendingDeleteIds.set(ids);
    this.focusVisitAction('.visit-delete-keep');
  }
  cancelVisitDelete(): void {
    if (this.deletingVisits()) return;
    this.visitPendingDeleteIds.set([]);
    this.visitDeleteError.set('');
    this.restoreVisitAction();
  }
  confirmVisitDelete(): void {
    const ids = this.visitPendingDeleteIds();
    if (!ids.length || this.deletingVisits() || this.updatingVisits() || !['owner', 'tenant'].includes(this.user.role)) return;
    const sessionToken = this.token;
    const version = this.visitActionVersion, tenant = this.user.role === 'tenant';
    this.deletingVisits.set(true);
    this.visitDeleteError.set('');
    this.http.delete<{ id: number | string }[]>(`${this.api}/visits/${tenant ? 'mine/bulk' : 'bulk'}`, { headers: this.headers(), body: tenant ? { ids, confirmAction: true } : { ids } }).subscribe({
      next: (deleted) => {
        if (!sameCredentials(sessionToken, this.token) || version !== this.visitActionVersion) return;
        const removed = new Set(deleted.map((visit) => Number(visit.id)));
        for (const id of removed) this.deletedVisitIds.add(id);
        this.visitRequests.update((visits) => visits.filter((visit) => !removed.has(visit.id)));
        this.selectedVisitRequest.update((visit) => visit && removed.has(visit.id) ? null : visit);
        this.resetVisitSelection();
        this.visitPendingDeleteIds.set([]);
        this.deletingVisits.set(false);
        this.showNotice(`${removed.size} visit request${removed.size === 1 ? '' : 's'} deleted.`, false, 'visits');
        this.load();
      },
      error: (error) => {
        if (!sameCredentials(sessionToken, this.token) || version !== this.visitActionVersion) return;
        this.deletingVisits.set(false);
        this.visitDeleteError.set(error.error?.message ?? 'Could not delete visit requests. Please try again.');
        if (error.status === 409) this.load();
      },
    });
  }
  viewVisitRequest(visit: VisitRequest): void { this.activity.open('visit', visit.id); this.selectedVisitRequest.set(visit); }
  messageOwner(request: OwnerMessageRequest): void {
    if (this.user.role !== 'tenant' || !Number.isSafeInteger(request.ownerId) || request.ownerId < 1) return;
    this.openRecordMessage(request);
  }
  private openRecordMessage(request: RecordMessageRequest): void {
    this.ownerMessageTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.ownerMessage.set(request);
  }
  closeOwnerMessage(): void {
    this.ownerMessage.set(null);
    afterNextRender(() => { if (this.ownerMessageTrigger?.isConnected) this.ownerMessageTrigger.focus({ preventScroll: true }); }, { injector: this.photoInjector });
  }
  messageTenant(tenantId: number | string | undefined, record?: { tenant_public_id?: string; boarding_house_name?: string; room_number?: string }): void {
    const id=typeof tenantId==='string'&&/^\d+$/.test(tenantId)?Number(tenantId):tenantId;
    if(this.user.role!=='owner'||typeof id!=='number'||!Number.isSafeInteger(id)||id<1)return;
    this.openRecordMessage(tenantMessageFor({...record,tenant_id:id}));
  }
  closeVisitRequestDetails(): void { this.selectedVisitRequest.set(null); }
  ownerPaymentFilters(): OwnerPaymentFilters {
    return {search:this.paymentSearch,month:this.paymentMonth,property:this.paymentPropertyFilter,room:this.paymentRoomFilter,method:this.paymentMethodFilter,status:this.paymentStatusFilter,type:this.ownerPaymentType};
  }
  setOwnerPaymentFilters(value: OwnerPaymentFilters): void {
    this.paymentSearch=value.search; this.paymentMonth=value.month; this.paymentPropertyFilter=value.property;
    this.paymentRoomFilter=value.room; this.paymentMethodFilter=value.method; this.paymentStatusFilter=value.status; this.ownerPaymentType=value.type || 'all';
  }
  paymentProperties(): string[] { return [...new Set([...this.properties().map(p=>p.name),...this.payments().map(p=>p.boarding_house_name)].filter((name): name is string=>!!name))].sort(); }
  filteredPayments(): Payment[] {
    const query=this.paymentSearch.trim().toLowerCase();
    return this.payments().filter(payment =>
      (!this.paymentLease() || Number(payment.booking_id) === Number(this.paymentLease()!.booking_id)) &&
      (!this.paymentMonth || (payment.rent_month || payment.created_at?.slice(0,7)) === this.paymentMonth) &&
      (this.paymentMethodFilter === 'all' || payment.payment_method === this.paymentMethodFilter) &&
      (this.paymentPropertyFilter === 'all' || payment.boarding_house_name === this.paymentPropertyFilter) &&
      (this.paymentRoomFilter === 'all' || payment.room_number === this.paymentRoomFilter) &&
      (!query || [payment.tenant_name,payment.tenant_email,payment.room_number,payment.boarding_house_name,payment.reference_number,payment.public_reference,payment.booking_reference].some(value=>value?.toLowerCase().includes(query)))
    );
  }
  ownerHistoryPayments(): Payment[] {
    const matchingIds=new Set(this.filteredPayments().map(payment=>payment.id));
    return groupReceipts(this.payments()).filter(payment=>matchingIds.has(payment.id)||(payment.allocations||[]).some(item=>matchingIds.has(item.id))).filter(payment =>
      (this.ownerPaymentType === 'all' || (this.ownerPaymentType === 'other' ? !['rent','utility','deposit','combined'].includes(payment.payment_for) : payment.payment_for===this.ownerPaymentType || (payment.allocations||[]).some(p=>p.payment_for===this.ownerPaymentType))) &&
      (this.paymentStatusFilter === 'all' || payment.payment_status === this.paymentStatusFilter)
    ).sort((a,b)=>Number(b.payment_status==='pending')-Number(a.payment_status==='pending') || Date.parse(b.created_at)-Date.parse(a.created_at));
  }
  ownerRentPayments(): Payment[] { return this.filteredPayments().filter(payment => payment.payment_for !== 'utility'); }
  ownerUtilityPayments(): Payment[] { return this.filteredPayments().filter(payment => payment.payment_for === 'utility'); }
  ownerUtilityPaymentIds(): number[] { return this.ownerUtilityPayments().map(payment => Number(payment.id)); }
  pendingPaymentCount(): number { return this.filteredPayments().filter(payment=>payment.payment_status==='pending' && payment.gateway_livemode!==false).length; }
  showPendingPayments(): void { this.ownerPaymentView='history'; this.ownerPaymentType='all'; this.paymentStatusFilter='pending'; }
  switchPaymentView(view: 'history'|'bills', event?: Event): void {
    this.ownerPaymentView=view;
    if(event){ event.preventDefault(); document.getElementById(view==='history'?'payment-history-tab':'utility-bills-tab')?.focus(); }
  }
  paymentTotal(status: 'paid' | 'pending' | 'failed'): number {
    return this.filteredPayments().filter(payment=>payment.payment_status===status && payment.gateway_livemode!==false)
      .reduce((total,payment)=>total+Number(payment.amount || 0),0);
  }
  paymentRoomLabel(value?: string): string { const room = value?.trim(); return room ? /^room\b/i.test(room) ? room.replace(/^room\b/i,'Room') : 'Room ' + room : 'Room'; }
  paymentRooms(): string[] {
    return [...new Set([...this.payments().map(payment => payment.room_number), ...(this.user.role === 'owner' ? this.rooms().map(room => room.room_number) : [])].filter((room): room is string => !!room))];
  }
  viewPayment(payment: Payment, event?: Event): void {
    this.activity.open('payment', payment.id);
    if (event?.currentTarget instanceof HTMLElement) event.currentTarget.focus();
    this.selectedPayment.set(payment);
  }
  onPaymentReviewed(message: string): void { this.showNotice(message, false, 'payments'); this.load(); }
  onPaymentSaved(message: string): void { this.requestedDepositPayment.set(null);this.selectedPayment.set(null); this.requestedRentPayment.set(null); this.showNotice(message, false, 'payments'); this.load(); }
  approveDepositPayment(bookingId:number):void{if(this.user.role!=='tenant')return;this.selectedPayment.set(null);this.requestedRentPayment.set(null);if(this.page()!=='payments')this.go('payments');this.requestedDepositPayment.set({requestId:++this.rentPaymentRequestId,bookingId});}
  approveRentPayment(reminder: Pick<RentReminder, 'booking_id' | 'rent_month' | 'can_pay'>,navigate = true): void {
    if (this.user.role !== 'tenant' || !reminder.can_pay || this.rentReminderError()) return;
    this.requestedDepositPayment.set(null);this.selectedPayment.set(null); if (navigate && this.page() !== 'payments') this.go('payments');
    this.requestedRentPayment.set({ requestId:++this.rentPaymentRequestId,bookingId:reminder.booking_id,rentMonth:reminder.rent_month });
  }
  viewRentSubmission(reminder: RentReminder): void {
    if (this.user.role !== 'tenant' || !reminder.payment_id) return;
    const payment = this.payments().find(record => record.id === reminder.payment_id);
    this.requestedRentPayment.set(null);
    this.viewPayment(payment || { id:reminder.payment_id,booking_id:reminder.booking_id,amount:reminder.amount,payment_for:'rent',payment_status:'pending',created_at:'' });
  }
  paymentStatusLabel(payment: Payment): string {
    if (payment.payment_provider) {
      const label = payment.payment_status === 'pending' ? 'Awaiting GCash' : payment.payment_status === 'failed' ? 'Checkout expired' : payment.payment_status.charAt(0).toUpperCase() + payment.payment_status.slice(1);
      return payment.gateway_livemode === false ? `TEST · ${label}` : label;
    }
    if (payment.rent_month && payment.submitted_by_role === 'tenant') {
      if (payment.payment_status === 'pending') return 'Pending verification';
      if (payment.payment_status === 'failed') return 'Declined';
    }
    return payment.payment_status.charAt(0).toUpperCase() + payment.payment_status.slice(1);
  }
  bookingRecordKey(booking: Booking, event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || !['Enter',' '].includes(event.key)) return;
    event.preventDefault(); this.viewBooking(booking);
  }
  viewBooking(booking: Booking): void { this.bookingMenuId.set(null); this.desktopBookingMenuPosition.set(null); this.activity.open('booking', booking.id); this.selectedBooking.set(booking); }
  viewLease(lease: Lease, event?: Event): void {
    if (this.user.role !== 'owner' || this.leaseBusy()) return;
    this.activity.open('lease', lease.id);
    this.leaseDetailsTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.selectedLease.set(lease);
    this.editingLease.set(false);
    this.confirmingLeaseEnd.set(false);
    this.confirmingLeaseArchive.set(false);
    this.confirmingLeaseReactivate.set(false);
    this.leaseActionError.set('');
    this.focusLeaseControl('.lease-details-close');
  }
  onLeaseKeydown(event: KeyboardEvent, lease: Lease): void {
    if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    this.viewLease(lease, event);
  }
  closeLeaseDetails(): void {
    this.pendingTenantLeaseId = null;
    this.requestedTenantLease.set(null);
    if (this.leaseBusy()) return;
    if (this.leaseUiTimer) clearTimeout(this.leaseUiTimer);
    this.selectedLease.set(null);
    this.editingLease.set(false);
    this.confirmingLeaseEnd.set(false);
    this.confirmingLeaseArchive.set(false);
    this.confirmingLeaseReactivate.set(false);
    this.leaseActionError.set('');
    if (this.leaseDetailsTrigger?.isConnected) this.leaseDetailsTrigger.focus();
    this.leaseDetailsTrigger = undefined;
  }
  private focusLeaseControl(selector: string): void {
    if (this.leaseUiTimer) clearTimeout(this.leaseUiTimer);
    this.leaseUiTimer = setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(), 0);
  }
  @HostListener('document:keydown', ['$event'])
  trapLeaseFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.selectedLease() || this.editingLease() || this.confirmingLeaseArchive()) return;
    const card = document.querySelector('.lease-details-modal');
    const controls = [...(card?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], summary') ?? [])].filter(control => control.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (!first || !last) { event.preventDefault(); (card as HTMLElement | null)?.focus(); return; }
    if (!card?.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
  leaseRentStatus(lease: Lease): string {
    if(lease.status === 'pending_verification') return 'Awaiting account';
    if(['unpaid','overdue'].includes(lease.current_payment_status || '') && Number(lease.current_paid_amount) > 0 && Number(lease.current_remaining_amount) > 0) return 'Partially paid';
    return ({paid:'Paid',pending:'Payment pending',overdue:'Overdue',unpaid:'Unpaid',not_due:'Not due'} as Record<string,string>)[lease.current_payment_status || ''] || 'Not available';
  }
  leasePayments(lease: Lease): Payment[] {
    return lease.booking_id ? this.payments().filter(payment => Number(payment.booking_id) === Number(lease.booking_id)) : [];
  }
  leasePaymentTotal(lease: Lease, status: string): number {
    return this.leasePayments(lease).filter(payment => payment.payment_status === status && payment.gateway_livemode !== false).reduce((sum, payment) => sum + Number(payment.amount), 0);
  }
  viewLeasePayments(lease: Lease): void {
    if (!lease.booking_id || this.leaseBusy()) return;
    this.resetFilters('payments');
    this.paymentLease.set(lease);
    this.go('payments');
  }
  leaseToday(): string { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()); }
  canEndLease(lease: Lease): boolean {
    return this.user.role === 'owner' && lease.status === 'active' && lease.start_date.slice(0, 10) <= this.leaseToday();
  }
  requestLeaseEnd(): void {
    const lease = this.selectedLease();
    if (!lease || !this.canEndLease(lease) || this.leaseBusy()) return;
    this.confirmingLeaseArchive.set(false);
    this.confirmingLeaseReactivate.set(false);
    this.leaseEndDateInput = this.leaseToday();
    this.leaseActionError.set('');
    this.confirmingLeaseEnd.set(true);
    this.focusLeaseControl('.lease-end-cancel');
  }
  cancelLeaseEnd(): void {
    if (this.leaseBusy()) return;
    this.confirmingLeaseEnd.set(false);
    this.leaseActionError.set('');
    this.focusLeaseControl('.lease-end-trigger');
  }
  confirmLeaseEnd(): void {
    const lease = this.selectedLease();
    if (!lease || !this.confirmingLeaseEnd() || !this.canEndLease(lease) || this.leaseBusy()) return;
    const date = this.leaseEndDateInput;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || date < lease.start_date.slice(0, 10) || date > this.leaseToday()) {
      this.leaseActionError.set('Choose an end date between the lease start date and today.');
      return;
    }
    const sessionToken = this.token;
    const actionVersion = ++this.leaseMutationVersion;
    this.endingLease.set(true);
    this.focusLeaseControl('.lease-details-modal');
    this.leaseActionError.set('');
    this.http.post<Lease>(`${this.api}/leases/${lease.id}/end`, { endDate: date }, { headers: this.headers() }).subscribe({
      next: updated => {
        if (!sameCredentials(sessionToken, this.token) || this.leaseMutationVersion !== actionVersion) return;
        this.leaseMutationVersion++;
        this.endingLease.set(false);
        this.confirmingLeaseEnd.set(false);
        const current = { ...lease, ...updated };
        this.leases.update(leases => leases.map(record => record.id === lease.id ? current : record));
        this.selectedLease.set(current);
        this.bookings.update(bookings => bookings.map(booking => Number(booking.id) === Number(lease.booking_id) ? { ...booking, status: 'completed' } : booking));
        this.showNotice('Lease ended. The booking is complete. Any unpaid bills remain in Payments.', false, 'leases');
        this.focusLeaseControl('.lease-details-close');
        this.load();
      },
      error: error => {
        if (!sameCredentials(sessionToken, this.token) || this.leaseMutationVersion !== actionVersion) return;
        this.leaseMutationVersion++;
        this.endingLease.set(false);
        this.leaseActionError.set(error.error?.message ?? 'Could not end the lease. Please try again.');
        if (error.status === 409 || error.status === 404) this.load();
      },
    });
  }
  canArchiveLease(lease: Lease): boolean {
    return this.user.role === 'owner' && (lease.status === 'ended' || !!lease.owner_archived_at);
  }
  canEditLease(lease: Lease): boolean { return this.user.role === 'owner' && !lease.owner_archived_at && ['active', 'ended'].includes(lease.status); }
  requestLeaseEdit(): void {
    const lease = this.selectedLease();
    if (!lease || !this.canEditLease(lease) || this.leaseBusy()) return;
    this.confirmingLeaseEnd.set(false); this.confirmingLeaseArchive.set(false); this.confirmingLeaseReactivate.set(false);
    this.editingLease.set(true);
  }
  cancelLeaseEdit(): void {
    if (this.leaseBusy()) return;
    this.editingLease.set(false); this.focusLeaseControl('.lease-edit-trigger');
  }
  onLeaseEditBusy(busy: boolean): void { this.leaseMutationVersion++; this.savingLease.set(busy); }
  onLeaseEdited(lease: Lease): void {
    if (!this.editingLease() || this.selectedLease()?.id !== Number(lease.id) || this.user.role !== 'owner') return;
    const current = { ...this.selectedLease()!, ...lease, id: Number(lease.id) };
    this.editingLease.set(false); this.selectedLease.set(current);
    this.leases.update(records => records.map(record => record.id === current.id ? current : record));
    this.showNotice('Lease changes saved. Existing payments were not changed.', false, 'leases');
    this.focusLeaseControl('.lease-edit-trigger'); this.load();
  }
  canReactivateLease(lease: Lease): boolean {
    return this.user.role === 'owner' && lease.status === 'ended' && !lease.owner_archived_at;
  }
  requestLeaseReactivate(): void {
    const lease = this.selectedLease();
    if (!lease || !this.canReactivateLease(lease) || this.leaseBusy()) return;
    this.confirmingLeaseArchive.set(false);
    this.confirmingLeaseEnd.set(false);
    this.leaseActionError.set('');
    this.confirmingLeaseReactivate.set(true);
  }
  cancelLeaseReactivate(): void {
    if (this.leaseBusy()) return;
    this.confirmingLeaseReactivate.set(false);
    this.focusLeaseControl('.lease-reactivate-trigger');
  }
  onLeaseReactivateBusy(busy: boolean): void {
    this.leaseMutationVersion++;
    this.reactivatingLease.set(busy);
    if (busy) this.focusLeaseControl('.lease-details-modal');
  }
  onLeaseReactivated(lease: Lease): void {
    if (!this.confirmingLeaseReactivate() || this.selectedLease()?.id !== Number(lease.id) || this.user.role !== 'owner') return;
    this.confirmingLeaseReactivate.set(false);
    const current = { ...this.selectedLease()!, ...lease, id: Number(lease.id) };
    this.leases.update(records => records.map(record => record.id === current.id ? current : record));
    this.selectedLease.set(current);
    this.bookings.update(records => records.map(record => Number(record.id) === Number(lease.booking_id) ? { ...record, status: 'confirmed', move_out_date: lease.end_date || undefined } : record));
    this.showNotice('Lease reactivated. Booking and payment history were kept. No payment was charged.', false, 'leases');
    this.focusLeaseControl('.lease-details-close');
    this.load();
  }
  requestLeaseArchive(lease = this.selectedLease(), event?: Event): void {
    if (!lease || !this.canArchiveLease(lease) || this.leaseBusy()) return;
    if (event || lease !== this.selectedLease()) this.viewLease(lease, event);
    this.confirmingLeaseEnd.set(false);
    this.confirmingLeaseReactivate.set(false);
    this.leaseArchiveIntent.set(lease.owner_archived_at ? 'restore' : 'archive');
    this.confirmingLeaseArchive.set(true);
    this.leaseActionError.set('');
  }
  cancelLeaseArchive(): void {
    if (this.leaseBusy()) return;
    this.confirmingLeaseArchive.set(false);
    this.leaseActionError.set('');
    this.focusLeaseControl('.lease-archive-trigger');
  }
  confirmLeaseArchive(): void {
    const lease = this.selectedLease();
    if (!lease || !this.confirmingLeaseArchive() || !this.canArchiveLease(lease) || this.leaseBusy()) return;
    if ((this.leaseArchiveIntent() === 'restore') !== !!lease.owner_archived_at) {
      this.leaseActionError.set('This lease visibility changed in another session. Cancel and review the updated record.');
      return;
    }
    const sessionToken = this.token;
    const actionVersion = ++this.leaseMutationVersion;
    this.archivingLease.set(true);
    this.leaseActionError.set('');
    this.focusLeaseControl('.lease-details-modal');
    const restoring = this.leaseArchiveIntent() === 'restore';
    this.http.post<{ id: number; owner_archived_at: string | null }>(`${this.api}/leases/${lease.id}/${restoring ? 'restore' : 'archive'}`, { confirmed: true }, {
      headers: this.headers(),
    }).subscribe({
      next: result => {
        if (sessionToken !== this.token || actionVersion !== this.leaseMutationVersion) return;
        this.leaseMutationVersion++;
        this.archivingLease.set(false);
        this.leases.update(records => records.map(record => record.id === lease.id ? {...record, owner_archived_at: result.owner_archived_at} : record));
        this.closeLeaseDetails();
        this.focusLeaseControl('app-owner-leases .dashboard-add-button');
        this.showNotice(restoring ? 'Lease restored to your list. Its status is unchanged.' : 'Lease archived in your view. Details and payment history were kept.', false, 'leases');
        this.load();
      },
      error: error => {
        if (sessionToken !== this.token || actionVersion !== this.leaseMutationVersion) return;
        this.leaseMutationVersion++;
        this.archivingLease.set(false);
        this.leaseActionError.set(error.error?.message ?? 'Could not update your lease list. Please try again.');
        if (error.status === 409 || error.status === 404) this.load();
      },
    });
  }
  openDashboardAlert(alert: DashboardAlert): void {
    if(this.user.role==='owner'&&alert.target?.type==='user'&&Number(alert.target.recordId)===Number(this.user.id)){this.activity.read([alert.id]);void this.router.navigateByUrl('/owner-onboarding');return;}
    const tab = alert.target ? ({ booking: 'bookings', visit: 'visits', payment: 'payments',lease:'leases',rent_due:'payments',utility_bill:'payments',user:'users',property:'properties',maintenance:'maintenance',support:'support',property_team:'properties',room:'rooms',review:'reviews' }[alert.target.type]) : alert.tab;
    if (!tab || !this.nav().some((item) => item.id === tab)) return;
    this.activity.read([alert.id]);
    this.selectedBooking.set(null);
    this.selectedVisitRequest.set(null);
    this.closeDetails();
    if (this.user.role === 'admin') this.closeAccountDetails();
    if (tab === 'bookings') {
      this.bookingSearchQuery = '';
      this.bookingStatusFilter = 'all';
      this.bookingPropertyFilter = 'all';
      this.bookingDateFilter = 'all';
      this.bookingStartDate = '';
      this.bookingEndDate = '';
    } else if (tab === 'visits') {
      this.visitSearchQuery = '';
      this.visitStatusFilter = 'all';
      this.visitPropertyFilter = 'all';
    } else if (tab === 'payments') {
      this.resetFilters('payments');
    } else if (tab === 'users' || tab === 'properties') {
      this.resetFilters(tab);
    }
    this.go(tab);
    if (!alert.target) return;
    if(alert.target.type==='utility_bill'){this.highlightedUtilityCharge.set(alert.target.recordId);return;}
    if (alert.target.type === 'rent_due') {
      const { recordId,rentMonth } = alert.target;
      const reminder = this.rentReminders().find(record => record.booking_id === recordId && record.rent_month === rentMonth);
      if (reminder?.can_pay) this.approveRentPayment(reminder,false);
      else if (reminder?.payment_id) this.viewRentSubmission(reminder);
      else this.showNotice('This reminder is no longer active. Review your current payment history.',false,'payments');
      return;
    }
    const { type, recordId } = alert.target;
    if (type === 'room') {
      const room = this.rooms().find(record => Number(record.id) === recordId);
      if (room) this.viewRoom(room);
    } else if (type === 'support') {
      this.requestedSupportRecord.set({id:recordId,sequence:++this.supportAlertSequence});
    } else if (type === 'maintenance') {
      if (this.user.role === 'owner') this.requestedMaintenanceRecord.set({ id:recordId, sequence:++this.maintenanceAlertSequence });
    } else if (type === 'booking') {
      const booking = this.bookings().find((record) => Number(record.id) === recordId);
      if (booking) this.viewBooking(booking);
    } else if (type === 'visit') {
      const visit = this.visitRequests().find((record) => Number(record.id) === recordId);
      if (visit) this.viewVisitRequest(visit);
    } else if (type === 'payment') {
      const payment = this.payments().find(record => record.id === recordId);
      if (payment) this.viewPayment(payment);
    } else if (type === 'lease' && this.user.role === 'tenant') {
      this.requestedTenantLease.set(null);
      this.pendingTenantLeaseId = recordId;
      this.load(new Set(['leases', 'bookings', 'payments', 'rentReminders']));
    } else if (type === 'lease') {
      const lease = this.leases().find(record => Number(record.id) === recordId);
      if (lease) this.viewLease(lease);
    } else if (type === 'user') {
      const account = this.users().find(record => Number(record.id) === recordId);
      if (account) this.viewAccount(account);
    } else if (type === 'property') {
      const property = this.properties().find(record => Number(record.id) === recordId);
      if (property) this.viewProperty(property);
    }
  }
  closeBookingDetails(): void { if (!this.bookingRecordBusy()) this.selectedBooking.set(null); }
  sidebarCount(tab:string):number {
    if(tab==='support')return this.support.unread();
    if(this.activity.serverBacked()&&tab!=='messages')return tab===this.page()?0:this.activity.sidebarCount(tab);
    if(tab==='payments' && this.user.role==='tenant')return tab===this.page()?0:this.activity.sidebarCount(tab);
    if(tab==='users' && this.user.role==='admin')return this.newUserCount();
    if(tab===this.page())return 0;
    if(tab==='messages' && ['owner','tenant'].includes(this.user.role))return this.sidebarBadges.messageCount(this.messaging.conversations());
    return this.user.role==='owner' && ['bookings','visits','payments','maintenance'].includes(tab)?this.sidebarBadges.count(tab as RecordBadgeTab,this.sidebarRecordIds(tab)):0;
  }
  private sidebarRecordIds(tab:string):number[] {
    if(tab==='bookings')return this.bookings().filter(record=>record.status==='pending').map(record=>record.id);
    if(tab==='maintenance')return this.maintenanceRequests().filter(record=>record.status==='pending').map(record=>record.id);
    if(tab==='visits')return this.visitRequests().filter(record=>record.status==='pending').map(record=>record.id);
    return groupReceipts(this.payments()).filter(record=>record.payment_status==='pending' && record.submitted_by_role==='tenant' && !record.payment_provider).map(record=>record.id);
  }
  markSidebarSeen(tab:string):void {
    if(this.activity.serverBacked())this.activity.seeTab(tab);
    if(tab==='messages' && ['owner','tenant'].includes(this.user.role))this.sidebarBadges.observeMessages(this.messaging.conversations(),true);
    else if(this.user.role==='owner' && ['bookings','visits','payments','maintenance'].includes(tab))this.sidebarBadges.acknowledge(tab as RecordBadgeTab,this.sidebarRecordIds(tab));
  }
  selectedBookingRecords():Booking[] {return this.bookings().filter(record=>this.canSelectBooking(record) && this.selectedBookingIds().has(record.id));}
  onBookingRecordBusy(busy:boolean):void {this.leaseMutationVersion++;this.bookingRecordBusy.set(busy);}
  onBookingRecordsChanged(result:BookingActionResult):void {
    this.leaseMutationVersion++;
    const removed=new Set(result.deletedIds?.map(Number)??[]);
    this.bookings.update(records=>records.filter(record=>!removed.has(record.id)).map(record=>({...record,...result.bookings?.find(updated=>Number(updated.id)===record.id)})));
    this.selectedBookingIds.set(new Set());this.bookingRemoval.set(null);
    this.selectedBooking.update(record=>record?this.bookings().find(updated=>updated.id===record.id)??null:null);
    this.showNotice(removed.size?'Selected bookings deleted.':'Selected bookings updated. Other requests stay pending.',false,'bookings');this.load();
  }
  requestBookingRemoval(booking:Booking):void {if(this.user.role==='owner' && this.canDeleteBooking(booking) && !this.leaseBusy()){this.bookingRemoval.set({...booking});this.bookingMenuId.set(null);}}
  confirmedBookings(): Booking[] { return this.bookings().filter((booking) => ['confirmed', 'checked_in'].includes(booking.status)); }
  toggleBookingSelection(id: number): void {
    if (this.leaseBusy() || !this.bookings().some(record => record.id === id && this.canSelectBooking(record))) return;
    const selected = new Set(this.selectedBookingIds());
    selected.has(id) ? selected.delete(id) : selected.add(id);
    this.selectedBookingIds.set(selected);
  }
  toggleAllBookingSelections(): void {
    if (this.leaseBusy()) return;
    const visibleIds = this.filteredOwnerBookings().filter(this.canSelectBooking).slice(0,100).map((booking) => booking.id);
    const selected = new Set(this.selectedBookingIds());
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
    visibleIds.forEach((id) => allVisibleSelected ? selected.delete(id) : selected.add(id));
    this.selectedBookingIds.set(selected);
  }
  areAllVisibleBookingsSelected(): boolean {
    const visibleIds = this.filteredOwnerBookings().filter(this.canSelectBooking).slice(0,100).map((booking) => booking.id);
    return visibleIds.length > 0 && visibleIds.every((id) => this.selectedBookingIds().has(id));
  }
  areSomeVisibleBookingsSelected(): boolean {
    const visible = this.filteredOwnerBookings().filter(this.canSelectBooking).slice(0,100);
    const selectedCount = visible.filter((booking) => this.selectedBookingIds().has(booking.id)).length;
    return selectedCount > 0 && selectedCount < visible.length;
  }
  async copyBookingReference(booking: Booking): Promise<void> {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(booking.booking_reference);
      this.showNotice('Booking reference copied.', false);
    } catch {
      this.showNotice('Could not copy the reference. Open booking details to select and copy it.', false);
    }
  }
  toggleBookingMenu(id: number, event?: MouseEvent): void {
    this.desktopBookingMenuPosition.set(null);
    this.bookingMenuId.update((openId) => openId === id ? null : id);
    if (this.bookingMenuId() !== null && event?.currentTarget instanceof HTMLElement && window.innerWidth > 850) {
      const rect = event.currentTarget.getBoundingClientRect();
      const width = 176, height = 86, gap = 6;
      this.desktopBookingMenuPosition.set({
        left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        top: Math.max(8, rect.bottom + gap + height <= window.innerHeight - 8 ? rect.bottom + gap : rect.top - height - gap),
      });
    }
  }
  closeDesktopBookingMenu(): void {
    if (this.desktopBookingMenuPosition()) { this.bookingMenuId.set(null); this.desktopBookingMenuPosition.set(null); }
  }
  filteredUsers(): User[] {
    const searchQuery = this.userSearchQuery.trim().toLocaleLowerCase();
    return this.users().filter((account) => {
      const searchMatches =
        !searchQuery ||
        (account.full_name || '').toLocaleLowerCase().includes(searchQuery) ||
        (account.email || '').toLocaleLowerCase().includes(searchQuery);
      const roleMatches = this.userRoleFilter === 'all' || accountRole(account) === this.userRoleFilter;
      const verificationMatches =
        this.userVerificationFilter === 'all' ||
        account.owner_verification_status === this.userVerificationFilter;
      const accountMatches =
        this.userAccountFilter === 'all' ||
        (this.userAccountFilter === 'active' ? account.is_active : !account.is_active);

      return searchMatches && roleMatches && verificationMatches && accountMatches;
    });
  }

  pendingOwnerVerificationCount(): number {
    return this.users().filter(
      (account) => account.role === 'owner' && account.owner_verification_status === 'pending' && (!account.owner_onboarding_required || account.owner_application_status==='pending'),
    ).length;
  }

  private userIdValue(id:unknown): string | null {
    const value = String(id); return /^[1-9]\d{0,18}$/.test(value) ? value : null;
  }
  private resetUserNotifications(): void {
    this.seenUserIds.set(null); this.userNotificationsAccount = ''; this.hasUserDirectorySnapshot = false; this.markUsersSeenOnLoad = false;
    this.restoreUserNotifications();
  }
  private restoreUserNotifications(): void {
    if (this.user.role !== 'admin' || !this.token) return;
    const key = `bhms:admin:${this.user.id}:users-seen-ids`;
    if (key === this.userNotificationsAccount) return;
    this.userNotificationsAccount = key; this.seenUserIds.set(null); this.hasUserDirectorySnapshot = false;
    try { const stored:unknown = JSON.parse(localStorage.getItem(key) ?? 'null'); if (Array.isArray(stored) && stored.every(id => typeof id === 'string' && this.userIdValue(id) !== null)) this.seenUserIds.set(new Set(stored)); } catch { /* Keep the badge usable when browser storage is unavailable. */ }
  }
  newUserCount(): number {
    const seen = this.seenUserIds();
    if (this.user.role !== 'admin' || !this.token || seen === null) return 0;
    return this.users().filter(account => { const id = this.userIdValue(account.id); return id !== null && id !== String(this.user.id) && !seen.has(id); }).length;
  }
  markUsersAsSeen(): void {
    this.restoreUserNotifications();
    if (this.user.role !== 'admin' || !this.token) return;
    if (!this.hasUserDirectorySnapshot) { this.markUsersSeenOnLoad = true; return; }
    const seen = new Set(this.seenUserIds() ?? []); for (const account of this.users()) { const id = this.userIdValue(account.id); if (id !== null) seen.add(id); }
    this.seenUserIds.set(seen); this.markUsersSeenOnLoad = false;
    try { localStorage.setItem(this.userNotificationsAccount,JSON.stringify([...seen])); } catch { /* The count still works for the current session. */ }
  }

  clearUserSearch(): void { this.userSearchQuery = ''; this.onUserFiltersChanged(); }

  onUserFiltersChanged(): void {
    this.userPage.set(1);
    this.selectedUserIds.set([]); this.closeUserActions();
    const records = document.querySelector<HTMLElement>('.users-records'); if (records) records.scrollTop = 0;
  }
  selectableUsers(): User[] { return this.filteredUsers().filter(account => Number(account.id) !== Number(this.user.id)); }
  selectedUsers(): User[] { return this.filteredUsers().filter(account => this.isUserSelected(account)); }
  canReviewOwner(account:User): boolean { return account.role === 'owner' && account.owner_verification_status === 'pending' && (!account.owner_onboarding_required || account.owner_application_status==='pending'); }
  selectedReviewOwners(): User[] { return this.selectedUsers().filter(account => this.canReviewOwner(account)); }
  isUserSelected(account:User): boolean { return this.selectedUserIds().includes(Number(account.id)); }
  isOwnUser(account:User): boolean { return Number(account.id) === Number(this.user.id); }
  allUsersSelected(): boolean { const accounts = this.selectableUsers().slice(0,100); return !!accounts.length && accounts.every(account => this.isUserSelected(account)); }
  someUsersSelected(): boolean { return !this.allUsersSelected() && this.selectableUsers().some(account => this.isUserSelected(account)); }
  userSelectionDisabled(account:User): boolean { return Number(account.id) === Number(this.user.id) || (this.selectedUserIds().length >= 100 && !this.isUserSelected(account)); }
  toggleUserSelection(account?: User): void {
    if (this.user.role !== 'admin' || this.reviewingOwners() || this.deletingUsers()) return;
    this.closeUserActions();
    if (!account) { this.selectedUserIds.set(this.allUsersSelected() ? [] : this.selectableUsers().slice(0,100).map(user => Number(user.id))); return; }
    if (this.userSelectionDisabled(account) && !this.isUserSelected(account)) return;
    const id = Number(account.id); this.selectedUserIds.update(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids,id]);
  }
  openUserActions(event:Event,account?:User,kind:'review'|'more' = 'review'): void {
    event.stopPropagation();
    if (this.user.role !== 'admin' || this.reviewingOwners() || this.deletingUsers() || !(event.currentTarget instanceof HTMLElement)) return;
    if (this.userActionTrigger === event.currentTarget && this.userActions()) { this.closeUserActions(true); return; }
    const accounts = account ? [account] : this.selectedReviewOwners();
    if (!accounts.length || (kind === 'review' && accounts.some(owner => !this.canReviewOwner(owner)))) return;
    this.userActionTrigger = event.currentTarget; const rect = this.userActionTrigger.getBoundingClientRect();
    const menuHeight = 100;
    this.userActions.set({ accounts,kind,left:Math.max(8,Math.min(rect.right-190,window.innerWidth-198)),top:Math.max(8,rect.bottom+menuHeight+8 <= window.innerHeight ? rect.bottom+5 : rect.top-menuHeight-5) });
    if (this.userActionTimer) clearTimeout(this.userActionTimer);
    this.userActionTimer = setTimeout(() => document.querySelector<HTMLButtonElement>('#user-action-menu button:not(:disabled)')?.focus(),0);
  }
  closeUserActions(restoreFocus = false): void {
    this.userActions.set(null); if (this.userActionTimer) clearTimeout(this.userActionTimer);
    if (restoreFocus && this.userActionTrigger?.isConnected) this.userActionTrigger.focus();
  }
  onUserMenuKeydown(event:KeyboardEvent): void {
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    event.preventDefault(); const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('#user-action-menu button:not(:disabled)'));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1 : (current+(event.key === 'ArrowDown' ? 1 : buttons.length-1))%buttons.length]?.focus();
  }
  reviewActionDisabled(status:'approved'|'rejected'): boolean { return this.userActions()?.accounts.every(account => account.owner_verification_status === status) ?? true; }
  @HostListener('document:keydown',['$event'])
  trapOwnerReviewFocus(event:KeyboardEvent): void {
    if (event.key !== 'Tab' || (!this.ownerReview() && !this.pendingUserDeletion())) return;
    const modal = document.querySelector<HTMLElement>(this.pendingUserDeletion() ? '.user-delete-confirmation' : '.owner-review-confirmation');
    const buttons = Array.from(modal?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)') || []);
    const first = buttons[0],last = buttons.at(-1);
    if (!first) { event.preventDefault(); modal?.focus(); }
    else if (!buttons.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  }
  ownerReviewNames(): string[] {return this.ownerReview()?.accounts.map(account=>(account.full_name||'Owner')+' · '+account.email)||[];}
  requestOwnerReview(status:'approved'|'rejected',accounts = this.userActions()?.accounts || []): void {
    if (this.user.role !== 'admin' || this.reviewingOwners() || this.deletingUsers()) return;
    const application=accounts.find(account=>account.owner_onboarding_required);if(application){this.closeUserActions();this.viewAccount(application);return;}
    const changed = accounts.filter(account => this.canReviewOwner(account));
    this.closeUserActions(); if (!changed.length) return;
    if (this.selectedAccount()) this.userActionTrigger = this.accountDetailsTrigger;
    this.closeAccountDetails(); this.ownerReviewError.set(''); this.ownerReview.set({ accounts:changed.map(account => ({ ...account })),status });
    if (this.userActionTimer) clearTimeout(this.userActionTimer);
    this.userActionTimer = setTimeout(() => document.querySelector<HTMLButtonElement>('.owner-review-cancel')?.focus(),0);
  }
  cancelOwnerReview(): void { if (this.reviewingOwners()) return; this.ownerReview.set(null); this.ownerReviewError.set(''); if (this.userActionTimer) clearTimeout(this.userActionTimer); this.userActionTimer = setTimeout(() => { if (this.userActionTrigger?.isConnected) this.userActionTrigger.focus(); },0); }
  private userReference(user: User): string | number { return user.public_id ?? Number(user.id); }
  confirmOwnerReview(): void {
    const review = this.ownerReview(); if (this.user.role !== 'admin' || !review || this.reviewingOwners()) return;
    const version = ++this.ownerReviewVersion; this.reviewingOwners.set(true); this.ownerReviewError.set('');
    this.http.post<User[]>(`${this.api}/users/owner-verifications`,{ verificationStatus:review.status,owners:review.accounts.map(account => ({ id:this.userReference(account),expectedStatus:account.owner_verification_status })) },{ headers:this.headers() }).subscribe({
      next: updated => { if (version !== this.ownerReviewVersion) return; this.ownerReviewVersion++; this.reviewingOwners.set(false); this.users.update(accounts => accounts.map(account => ({ ...account,...updated.find(row => Number(row.id) === Number(account.id)) }))); this.selectedUserIds.set([]); this.ownerReview.set(null); if (this.userActionTrigger?.isConnected) this.userActionTrigger.focus(); this.showNotice(`${updated.length} account(s) ${review.status}. Account activation is unchanged.`,false,'users'); },
      error: error => { if (version !== this.ownerReviewVersion) return; this.reviewingOwners.set(false); this.ownerReviewError.set(error.error?.message ?? 'Could not complete the review. Refresh accounts before retrying.'); },
    });
  }
  requestUserDeletion(accounts = this.userActions()?.accounts || [],event?:Event): void {
    event?.stopPropagation();
    if (this.user.role !== 'admin' || this.deletingUsers() || this.deactivatingUserId() !== null || this.reviewingOwners() || !accounts.length || accounts.length > 100 || accounts.some(account => Number(account.id) === Number(this.user.id))) return;
    if (event?.currentTarget instanceof HTMLElement) this.userActionTrigger = event.currentTarget;
    this.closeUserActions(); this.closeAccountDetails(); this.ownerReview.set(null); this.userDeletionError.set(''); this.blockedUserDeletions.set([]); this.userDeleteAcknowledged = false;
    this.pendingUserDeletion.set(accounts.map(account => ({ ...account })));
    this.userDeletionChecked.set(false); this.userDeletionBlocked.set(false); this.userDeactivationNotice.set(''); this.checkingUserDeletion.set(true);
    const version = ++this.ownerReviewVersion;
    this.http.get<{ accounts:UserDeletionAccount[];canDelete:boolean }>(`${this.api}/users/deletion-check`,{ headers:this.headers(),params:{ ids:accounts.map(account => this.userReference(account)).join(',') } }).subscribe({
      next: result => {
        if (version !== this.ownerReviewVersion) return;
        this.checkingUserDeletion.set(false); this.userDeletionChecked.set(true); this.pendingUserDeletion.set(result.accounts);
        this.blockedUserDeletions.set(result.accounts.filter(account => account.linkedRecords.length)); this.userDeletionBlocked.set(!result.canDelete);
        this.focusUserDeletionMessage();
      },
      error: error => { if (version !== this.ownerReviewVersion) return; this.checkingUserDeletion.set(false); this.userDeletionError.set(error.error?.message ?? 'Could not check this account. Refresh and try again.'); this.focusUserDeletionMessage(); },
    });
    this.userActionTimer = setTimeout(() => document.querySelector<HTMLButtonElement>('.user-delete-x')?.focus(),0);
  }
  private focusUserDeletionMessage(): void {
    if (this.userActionTimer) clearTimeout(this.userActionTimer);
    this.userActionTimer = setTimeout(() => {
      const modal = document.querySelector<HTMLElement>('.user-delete-confirmation'); if (modal) modal.scrollTop = 0;
      (modal?.querySelector<HTMLElement>('.user-delete-warning,.user-delete-error-banner') || modal?.querySelector<HTMLElement>('.user-delete-x'))?.focus({ preventScroll:true });
    },0);
  }
  cancelUserDeletion(): void {
    if (this.deletingUsers() || this.deactivatingUserId() !== null) return;
    this.ownerReviewVersion++; this.pendingUserDeletion.set(null); this.checkingUserDeletion.set(false); this.userDeletionChecked.set(false); this.userDeletionBlocked.set(false);
    this.userDeleteAcknowledged = false; this.userDeletionError.set(''); this.blockedUserDeletions.set([]); this.userDeactivationNotice.set('');
    if (this.userActionTimer) clearTimeout(this.userActionTimer);
    this.userActionTimer = setTimeout(() => { if (this.userActionTrigger?.isConnected) this.userActionTrigger.focus(); },0);
  }
  deactivateBlockedUser(account:UserDeletionAccount): void {
    const target = this.blockedUserDeletions().find(user => Number(user.id) === Number(account.id));
    if (this.user.role !== 'admin' || !this.userDeletionBlocked() || !target || target.is_active === false || this.isOwnUser(target) || this.deletingUsers() || this.deactivatingUserId() !== null) return;
    const version = ++this.ownerReviewVersion; this.deactivatingUserId.set(Number(target.id)); this.userDeletionError.set(''); this.userDeactivationNotice.set('');
    this.http.put<User>(`${this.api}/users/${this.userReference(target)}`,{ isActive:false },{ headers:this.headers() }).subscribe({
      next: updated => {
        if (version !== this.ownerReviewVersion) return;
        this.ownerReviewVersion++; this.deactivatingUserId.set(null);
        const update = (user:User) => Number(user.id) === Number(target.id) ? { ...user,...updated } : user;
        this.users.update(users => users.map(update)); this.pendingUserDeletion.update(users => users?.map(update) ?? null);
        this.blockedUserDeletions.update(users => users.map(user => ({ ...user,...update(user) })));
        this.userDeactivationNotice.set(`${target.full_name || target.email} has been deactivated. The account and its linked records were preserved.`);
        this.focusUserDeletionMessage();
      },
      error: error => { if (version !== this.ownerReviewVersion) return; this.deactivatingUserId.set(null); this.userDeletionError.set(error.error?.message ?? 'Could not deactivate this account. Please try again.'); this.focusUserDeletionMessage(); },
    });
  }
  confirmUserDeletion(): void {
    const accounts = this.pendingUserDeletion();
    if (this.user.role !== 'admin' || !accounts?.length || !this.userDeletionChecked() || this.checkingUserDeletion() || this.userDeletionBlocked() || !this.userDeleteAcknowledged || this.deletingUsers() || this.deactivatingUserId() !== null || accounts.some(account => Number(account.id) === Number(this.user.id))) return;
    const version = ++this.ownerReviewVersion; this.deletingUsers.set(true); this.userDeletionError.set(''); this.blockedUserDeletions.set([]);
    this.http.post<{ deletedIds:(number|string)[] }>(`${this.api}/users/bulk-delete`,{ userIds:accounts.map(account => this.userReference(account)),confirmDeletion:true },{ headers:this.headers() }).subscribe({
      next: result => { if (version !== this.ownerReviewVersion) return; this.ownerReviewVersion++; const deleted = new Set(result.deletedIds.map(Number)); this.users.update(users => users.filter(user => !deleted.has(Number(user.id)))); this.selectedUserIds.set([]); this.deletingUsers.set(false); this.pendingUserDeletion.set(null); this.userDeleteAcknowledged = false; this.showNotice(`${deleted.size} account(s) permanently deleted.`,false,'users'); this.userActionTimer = setTimeout(() => document.querySelector<HTMLElement>('.users-records')?.focus(),0); },
      error: error => {
        if (version !== this.ownerReviewVersion) return;
        this.deletingUsers.set(false); this.userDeleteAcknowledged = false; this.userDeletionError.set(error.error?.message ?? 'Could not confirm deletion. Refresh the list before trying again.');
        const blocked = Array.isArray(error.error?.blockedUsers) ? error.error.blockedUsers : [];
        if (blocked.length || error.error?.code === 'USER_HAS_LINKED_RECORDS') {
          this.userDeletionBlocked.set(true);
          this.blockedUserDeletions.set(blocked.length ? blocked.map((item:UserDeletionAccount) => ({ ...accounts.find(user => Number(user.id) === Number(item.id)),...item })) : accounts.map(account => ({ ...account,linkedRecords:[] })));
        }
        this.focusUserDeletionMessage();
      },
    });
  }
  private loadMaintenanceActivity(): void {
    if (!['owner','tenant'].includes(this.user.role) || !this.token) return;
    const request = ++this.maintenanceActivityRequest, token = this.token, account = this.user.id;
    this.trackRefresh(this.http.get<MaintenanceRequest[]>(this.api + '/maintenance', { headers: this.headers() })).subscribe({
      next: records => { if (request === this.maintenanceActivityRequest && sameCredentials(token, this.token) && ['owner','tenant'].includes(this.user.role) && this.user.id === account) this.setData('maintenance', records); },
      error: () => { /* Maintenance displays its own load errors; notification polling must not interrupt other tabs. */ },
    });
  }
  onMaintenanceRecordsChanged(records: MaintenanceRequest[]): void { if (['owner','tenant'].includes(this.user.role)) this.setData('maintenance',records); }
  onMaintenanceRecordOpened(id:number): void { if (this.requestedMaintenanceRecord()?.id === id) this.requestedMaintenanceRecord.set(null); }
  load(changed?:Set<string>): void {
    if(!changed||changed.has('maintenance'))this.loadMaintenanceActivity();
    const overviewVersion = this.adminOverviewVersion;
    const overviewRequest = ++this.adminOverviewRequest;
    const overviewSources = new Set<string>(['users','properties'].filter(key=>!changed||changed.has(key)));
    const pendingOverview = new Set(overviewSources);
    const isAdminOverview = this.user.role === 'admin';
    const isOwner = this.user.role === 'owner';
    if (isOwner) {
      this.ownerOverviewNow.set(new Date());
    }
    const acceptsOverviewSource = (key:string) => overviewVersion === this.adminOverviewVersion && overviewRequest >= this.adminOverviewApplied[key as OverviewSource];
    let overviewComplete = true;
    if (isAdminOverview) { this.adminOverviewRefreshing.set(overviewSources.size>0); this.adminOverviewNow.set(new Date()); }
    const finishOverviewSource = (key:string,result:'ready'|'error'|'skipped') => {
      if (!isAdminOverview || !overviewSources.has(key) || !acceptsOverviewSource(key)) return;
      if (result !== 'skipped') { this.adminOverviewApplied[key as OverviewSource] = overviewRequest; this.adminOverviewSources.update(sources => ({ ...sources,[key as OverviewSource]:result })); }
      if (result !== 'ready') overviewComplete = false;
      pendingOverview.delete(key);
      if (!pendingOverview.size) { if (overviewRequest === this.adminOverviewRequest) this.adminOverviewRefreshing.set(false); this.adminOverviewNow.set(new Date()); if (overviewComplete) this.adminOverviewUpdatedAt.set(new Date().toISOString()); }
    };
    const adminPropertyVersion = this.adminPropertyMutationVersion;
    const ownerPropertyDeleteVersion = this.ownerPropertyDeleteVersion;
    const ownerRoomDeleteVersion = this.ownerRoomDeleteVersion;
    const ownerVersion = this.ownerReviewVersion;
    const reminderVersion = ++this.rentReminderLoadVersion;
    const sessionToken = this.token;
    const dataSession = this.refreshSession;
    const leaseVersion = this.leaseMutationVersion;
    // A late response from before a tenant opened a lease alert must not restore the old status.
    const tenantLeaseVersion = this.user.role === 'tenant' && (!changed || changed.has('leases') || changed.has('bookings'))
      ? ++this.tenantLeaseRequest : null;
    this.loading.set(true);
    const paths: Record<string, string> = {
      bookings: this.user.role === 'admin' ? '' : '/bookings',
      visits: this.user.role === 'owner' || this.user.role === 'tenant' ? '/visits' : '',
      payments: this.user.role === 'admin' ? '' : '/payments',
      rentReminders: this.user.role === 'tenant' ? '/payments/reminders' : '',
      leases: this.user.role === 'admin' ? '' : '/leases',
      properties:
        this.user.role === 'owner'
          ? '/boarding-houses/mine'
          : this.user.role === 'admin'
            ? '/boarding-houses/manage'
            : '',
      rooms: this.user.role === 'owner' ? '/rooms/mine' : '',
      users: this.user.role === 'admin' ? '/users' : '',
    };
    if (isOwner) this.ownerOverviewSources.update(previous=>({...previous,...Object.fromEntries(Object.entries(paths).filter(([key,path])=>path&&(!changed||changed.has(key))).map(([key])=>[key,'loading' as const]))}));
    const requests = Object.entries(paths)
      .filter(([key, path]) => path && (!changed || changed.has(key) || key==='rentReminders' && changed.has('payments') || ['rooms','leases'].includes(key) && (changed.has('leases')||changed.has('bookings'))))
      .map(([key, path]) =>
        this.trackRefresh(key==='users'?this.directory.load(this.api+path,this.headers()):this.http.get<unknown[]>(this.api+path,{headers:this.headers()}), key)
          .subscribe({
            next: (data) => {
              if (dataSession !== this.refreshSession || !sameCredentials(sessionToken, this.token) || (isOwner && overviewRequest !== this.adminOverviewRequest) || (isAdminOverview && overviewSources.has(key) && !acceptsOverviewSource(key))) return;
              if (key === 'leases' && tenantLeaseVersion !== null && tenantLeaseVersion !== this.tenantLeaseRequest) return;
              const accepted = (key !== 'properties' || (adminPropertyVersion === this.adminPropertyMutationVersion && !this.savingAdminProperty())) && (key !== 'users' || (ownerVersion === this.ownerReviewVersion && !this.reviewingOwners() && !this.deletingUsers() && this.deactivatingUserId() === null)) && (key !== 'rentReminders' || reminderVersion === this.rentReminderLoadVersion) && ((key === 'leases' && tenantLeaseVersion !== null) || !['leases', 'bookings', 'rooms'].includes(key) || (leaseVersion === this.leaseMutationVersion && !this.leaseBusy()));
              const applied = accepted && (key !== 'rooms' || (ownerRoomDeleteVersion === this.ownerRoomDeleteVersion && !this.deletingRoom())) && (!['properties','rooms'].includes(key) || (ownerPropertyDeleteVersion === this.ownerPropertyDeleteVersion && !this.deletingProperty()));
              if (applied) this.setData(key, data);
              finishOverviewSource(key,applied ? 'ready' : 'skipped');
              if (isOwner) this.ownerOverviewSources.update(sources => ({...sources, [key]: applied ? 'ready' : 'error'}));
            },
            error: (error) => {
              if (key === 'leases' && tenantLeaseVersion !== null) {
                if (tenantLeaseVersion !== this.tenantLeaseRequest || dataSession !== this.refreshSession) return;
                this.pendingTenantLeaseId = null;
              }
              if (dataSession !== this.refreshSession || !sameCredentials(sessionToken, this.token) || (isOwner && overviewRequest !== this.adminOverviewRequest) || (isAdminOverview && overviewSources.has(key) && !acceptsOverviewSource(key))) return; finishOverviewSource(key,'error'); if (isOwner) this.ownerOverviewSources.update(sources => ({...sources, [key]: 'error'})); if ((isAdminOverview && overviewSources.has(key) || isOwner) && this.page() === 'overview') return; if (key === 'rentReminders') { if (reminderVersion === this.rentReminderLoadVersion) { this.rentReminders.set([]); this.rentReminderError.set(error.error?.message ?? 'Could not load upcoming rent reminders.'); } } else this.fail(error.error?.message ?? 'Could not load dashboard data.'); },
          }),
      );
    if (!requests.length) this.loading.set(false);
    else setTimeout(() => this.loading.set(false), 350);
  }
  onAdminOverviewNavigate(destination:OverviewDestination): void {
    if (this.user.role !== 'admin') return;
    if (destination === 'users' || destination === 'pendingOwners') { this.resetFilters('users'); if (destination === 'pendingOwners') { this.userRoleFilter = 'all'; this.userVerificationFilter = 'pending'; this.onUserFiltersChanged(); } this.go('users'); }
    else this.go(destination);
  }
  onPropertyCreated(): void {
    this.showAddPropertyCard.set(false);
    this.showNotice('Property submitted. You can add rooms after an admin approves it.', true, 'properties');
    this.load();
  }
  propertyStatus(property: Property, status: 'approved' | 'suspended'): void {
    if (this.user.role === 'admin') { this.requestAdminPropertyAction(property,status === 'approved' ? (property.status === 'pending' ? 'approve' : 'activate') : 'reject'); return; }
    this.http
      .put(`${this.api}/boarding-houses/${property.id}`, { status }, { headers: this.headers() })
      .subscribe({
        next: () => {
          this.showNotice(`Property ${status}.`, true, 'properties');
          this.load();
        },
        error: (error) => this.fail(error.error?.message ?? 'Could not update property approval.'),
      });
  }
  private restoreAdminPropertyView(): void {
    let view: 'grid' | 'list' = 'grid';
    if (this.user.role === 'admin') {
      try { if (localStorage.getItem(`bhms:admin:${this.user.id}:properties:view`) === 'list') view = 'list'; }
      catch { /* Use the default when storage is unavailable. */ }
    }
    this.adminPropertyView.set(view);
  }
  setAdminPropertyView(view: 'grid' | 'list'): void {
    if (this.user.role !== 'admin' || !['grid', 'list'].includes(view)) return;
    this.adminPropertyView.set(view);
    this.closeAdminPropertyMenu();
    try { localStorage.setItem(`bhms:admin:${this.user.id}:properties:view`, view); }
    catch { /* Keep the selection for this session. */ }
    const records = document.querySelector<HTMLElement>('.admin-properties-grid');
    if (records) records.scrollTop = 0;
  }
  private restoreOwnerRecordViews(): void {
    for (const section of ['properties','rooms'] as const) {
      let view:'grid' | 'list' = section === 'properties' && this.user.role === 'owner' ? 'list' : 'grid';
      if (this.user.role === 'owner') { try { const stored = localStorage.getItem(`bhms:owner:${this.user.id}:${section}:view`); if (stored === 'grid' || stored === 'list') view = stored; } catch { /* Layout controls still work without storage. */ } }
      (section === 'properties' ? this.ownerPropertyView : this.ownerRoomView).set(view);
    }
  }
  setOwnerRecordView(section:'properties' | 'rooms',view:'grid' | 'list'): void {
    if (this.user.role !== 'owner' || !['grid','list'].includes(view)) return;
    (section === 'properties' ? this.ownerPropertyView : this.ownerRoomView).set(view);
    try { localStorage.setItem(`bhms:owner:${this.user.id}:${section}:view`,view); } catch { /* Keep the current-session choice if storage is blocked. */ }
    const records = document.querySelector<HTMLElement>(section === 'properties' ? '.owner-inventory-card .property-card-grid' : '.owner-room-grid');
    if (records) records.scrollTop = 0;
  }
  roomCapacityLocked(): boolean { return ['single','double'].includes(this.roomForm.roomType); }
  setRoomCapacity(): void { if (this.roomCapacityLocked()) this.roomForm.capacity = this.roomForm.roomType === 'single' ? '1' : '2'; }
  approvedRoomProperties(): Property[] { return this.properties().filter(property => property.status === 'approved'); }

  onEditRoomTypeChange(): void {if(this.editRoomForm.roomType==='transient'){this.editRoomForm.monthlyRate='';this.editRoomForm.depositMonths='0';this.editReservation.fee='0';this.editReservation.hours=4;}else if(this.editingRoom()?.room_type!=='transient' && this.editRoomForm.rentalMode === (this.editingRoom()?.whole_room_capacity ? 'entire_room' : 'per_slot'))this.editRoomForm.monthlyRate=String(this.editingRoom()?.monthly_rate??'');}
  onNewRoomTypeChange(): void {
    this.roomForm.rentalMode = this.roomForm.roomType === 'studio' ? 'entire_room' : 'per_slot';
    this.setRoomCapacity();this.roomForm.monthlyRate='';this.roomForm.depositMonths='0';this.roomReservation.fee='0';this.roomReservation.hours=this.roomForm.roomType==='transient'?4:24;}
  roomReservation={fee:'0',policy:'refundable',hours:24,note:''};editReservation={fee:'0',policy:'refundable',hours:24,note:''};
  private reservationPayload(edit=false):Record<string,string|number>{if((edit?this.editRoomForm.roomType:this.roomForm.roomType)==='transient'){const policy=edit?this.editReservation:this.roomReservation;return {nightlyRate:Number(edit?this.editRoomForm.monthlyRate:this.roomForm.monthlyRate),reservationRefundPolicy:policy.policy,reservationHoldHours:Number(policy.hours),reservationPolicyNote:policy.note};}const r=edit?this.editReservation:this.roomReservation;if(Number(r.fee)===0&&r.policy==='refundable'&&r.hours===24&&!r.note&&(!edit||!Number(this.editingRoom()?.reservation_fee_cents)))return {};return {reservationFee:r.fee,reservationRefundPolicy:r.policy,reservationHoldHours:r.hours,reservationPolicyNote:r.note};}
  private emptyNewRoomForm(): {rentalMode?:string;boardingHouseId:string;roomNumber:string;roomType:string;description:string;monthlyRate:string;depositMonths:string;capacity:string;isPublic?:boolean} {
    return { isPublic:true, boardingHouseId: '', roomNumber: '', roomType: '', description: '', monthlyRate: '', depositMonths: '0', capacity: '' };
  }
  private resetNewRoomDraft(): void {
    this.confirmingAddRoomClose.set(false);
    this.roomCreateStep.set(1);
    this.roomPhotoSelectionVersion++;this.readingRoomPhotos.set(false);
    if (this.ownerPhotos()?.label === 'New room photos') {
      this.ownerPhotoViewer?.closeViewer();
      this.ownerPhotos.set(null);
    }
    this.roomPhotoPreviews.forEach(preview => URL.revokeObjectURL(preview));
    this.roomPhotos = [];
    this.roomPhotoPreviews = [];
    this.roomForm = this.emptyNewRoomForm();this.roomReservation={fee:'0',policy:'refundable',hours:24,note:''};
    this.roomPhotoError = '';
    this.roomCreationError.set('');
  }
  private invalidNewRoom(message: string, selector: string): false {
    this.roomCreateStep.set(/house|roomNumber|roomType|capacity/.test(selector)?1:2);
    this.roomCreationError.set(message);
    this.focusNewRoomControl(selector);
    return false;
  }
  private focusNewRoomControl(selector: string): void {
    if(this.ownerRoomDetailsTimer)clearTimeout(this.ownerRoomDetailsTimer);
    this.ownerRoomDetailsTimer=setTimeout(()=>{const input=document.querySelector<HTMLElement>('.add-room-card '+selector);const details=input?.closest('details');if(details)details.open=true;const body=document.querySelector<HTMLElement>('.add-room-card .room-editor-body');if(body)body.scrollTop=0;input?.focus();},0);
  }
  newRoomPropertyName(): string { return this.properties().find(property=>Number(property.id)===Number(this.roomForm.boardingHouseId))?.name || 'Choose a property'; }
  private validNewRoomDetails(): boolean {
    this.setRoomCapacity();
    if(!this.properties().some(property=>Number(property.id)===Number(this.roomForm.boardingHouseId)&&property.status==='approved'))return this.invalidNewRoom('Select an approved property for this room.','[name="house"]');
    if(!this.roomForm.roomNumber.trim()||this.roomForm.roomNumber.trim().length>50)return this.invalidNewRoom('Enter a room number between 1 and 50 characters.','[name="roomNumber"]');
    if(this.duplicateRoomNumber())return this.invalidNewRoom('This property already has that room number. Choose another number or edit the existing room.','[name="roomNumber"]');
    if(!['single','double','bedspace','studio','transient'].includes(this.roomForm.roomType))return this.invalidNewRoom('Choose a room type.','[name="roomType"]');
    if(!Number.isSafeInteger(+this.roomForm.capacity)||+this.roomForm.capacity<1)return this.invalidNewRoom('Enter a whole-number capacity of at least 1.','[name="capacity"]');
    return true;
  }
  private validNewRoomPricing(): boolean {
    if(String(this.roomForm.monthlyRate??'').trim()===''||!Number.isFinite(+this.roomForm.monthlyRate)||+this.roomForm.monthlyRate<0)return this.invalidNewRoom('Enter a valid monthly rate of zero or more.','[name="rate"]');
    if(!['0','1','2'].includes(this.roomForm.depositMonths))return this.invalidNewRoom('Select None, 1 Month or 2 Months.','[name="depositMonths"]');
    if(this.roomForm.roomType==='transient'){if(![2,4,6,12].includes(Number(this.roomReservation.hours)))return this.invalidNewRoom('Choose a payment window of 2, 4, 6, or 12 hours.','[name="newTransientReservationHours"]');if(Number(this.roomForm.monthlyRate)<=0)return this.invalidNewRoom('Enter a daily price greater than zero.','[name="rate"]');if(!['refundable','non_refundable'].includes(this.roomReservation.policy)||this.roomReservation.note.length>500)return this.invalidNewRoom('Choose a cancellation policy and keep its details within 500 characters.','[name="newReservationPolicy"]');return true;}
    if(String(this.roomReservation.fee??'').trim()===''||!Number.isFinite(Number(this.roomReservation.fee))||Number(this.roomReservation.fee)<0)return this.invalidNewRoom('Enter a reservation amount of zero or more.','[name="newReservationFee"]');
    if(Math.round(Number(this.roomReservation.fee)*100)>Math.round(Number(this.roomForm.monthlyRate)*100))return this.invalidNewRoom('Reservation payment cannot exceed one month of rent.','[name="newReservationFee"]');
    if(!Number.isInteger(Number(this.roomReservation.hours))||Number(this.roomReservation.hours)<1||Number(this.roomReservation.hours)>72)return this.invalidNewRoom('Set a payment window from 1 to 72 hours.','[name="newReservationHours"]');
    if(!['refundable','non_refundable'].includes(this.roomReservation.policy))return this.invalidNewRoom('Choose a tenant cancellation policy.','[name="newReservationPolicy"]');
    if(this.roomReservation.note.length>500)return this.invalidNewRoom('Keep policy details within 500 characters.','[name="newReservationNote"]');
    return true;
  }
  submitNewRoomStep(): void {
    if(this.addingRoom()||this.readingRoomPhotos()||this.user.role!=='owner')return;
    this.roomCreationError.set('');
    if(this.roomCreateStep()===3){this.addRoom();return;}
    if(!(this.roomCreateStep()===1?this.validNewRoomDetails():this.validNewRoomDetails()&&this.validNewRoomPricing()))return;
    this.roomCreateStep.update(step=>Math.min(3,step+1));this.focusNewRoomControl('#room-create-step-title');
  }
  backToNewRoomStep(step: number): void {
    if(this.addingRoom()||this.readingRoomPhotos()||!Number.isInteger(step)||step<1||step>this.roomCreateStep())return;
    this.roomCreationError.set('');this.roomCreateStep.set(step);this.focusNewRoomControl('#room-create-step-title');
  }
  openAddRoom(): void {
    this.ownerRoomDetailsTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.roomCreateStep.set(1); this.setRoomCapacity(); this.roomCreationError.set(''); this.roomPhotoError = ''; this.showAddRoomCard.set(true);
    this.focusRoomDetailsControl('.add-room-card .modal-close');
  }
  setOwnerRoomFilters(filters: RoomInventoryFilters): void {
    this.ownerRoomFilters.set(filters);
    const records = document.querySelector<HTMLElement>('.owner-room-grid');
    if (records) records.scrollTop = 0;
  }
  closeAddRoom(): void {
    if (!this.showAddRoomCard() || this.confirmingAddRoomClose() || this.addingRoom() || this.readingRoomPhotos() || this.ownerPhotoViewer?.enlarged()) return;
    const { boardingHouseId, roomNumber, roomType, description, monthlyRate, capacity, depositMonths, isPublic } = this.roomForm;
    const { fee, hours, policy, note } = this.roomReservation;
    const hasEntries = [boardingHouseId, roomNumber, roomType, description, monthlyRate, capacity, note]
      .some(value => String(value ?? '').trim() !== '');
    if (hasEntries || depositMonths !== '0' || isPublic === false || this.roomPhotos.length ||
        String(fee) !== '0' || Number(hours) !== 24 || policy !== 'refundable') {
      this.confirmingAddRoomClose.set(true);
      return;
    }
    this.resetNewRoomDraft();
    this.finishCloseAddRoom();
  }

  confirmAddRoomClose(keepDraft: boolean): void {
    if (!this.confirmingAddRoomClose() || this.addingRoom() || this.readingRoomPhotos()) return;
    if (!keepDraft) this.resetNewRoomDraft();
    this.finishCloseAddRoom();
  }

  private finishCloseAddRoom(): void {
    this.confirmingAddRoomClose.set(false);
    this.showAddRoomCard.set(false);
    if (this.ownerRoomDetailsTimer) clearTimeout(this.ownerRoomDetailsTimer);
    this.ownerRoomDetailsTimer = setTimeout(() => { if (this.ownerRoomDetailsTrigger?.isConnected) this.ownerRoomDetailsTrigger.focus(); },0);
  }
  duplicateRoomNumber(): boolean {
    const number = this.roomForm.roomNumber.trim();
    return !!number && this.rooms().some(room => Number(room.boarding_house_id) === Number(this.roomForm.boardingHouseId) && room.room_number.trim() === number);
  }
  addRoom(): void {
    if (this.addingRoom() || this.readingRoomPhotos() || this.user.role !== 'owner') return;
    this.roomCreationError.set('');
    if(!this.validNewRoomDetails()||!this.validNewRoomPricing())return;
    const publish = this.roomForm.isPublic !== false;
    if (publish && !this.roomPhotos.length) {
      this.roomCreationError.set('Add at least one room photo before making this listing public.');
      return;
    }
    const version = ++this.roomCreationVersion;
    this.addingRoom.set(true);
    const body = {
      boardingHouseId: +this.roomForm.boardingHouseId,
      roomNumber: this.roomForm.roomNumber.trim(),
      roomType: this.roomForm.roomType,
      ...(this.roomForm.roomType !== 'transient' && this.roomForm.rentalMode ? { rentalMode: this.roomForm.rentalMode } : {}),
      description: this.roomForm.description,
      ...this.reservationPayload(),monthlyRate:this.roomForm.roomType==='transient'?0:+this.roomForm.monthlyRate,depositMonths:this.roomForm.roomType==='transient'?0:Number(this.roomForm.depositMonths),
      capacity: +this.roomForm.capacity,
      isPublic: false,
    };
    this.http.post(`${this.api}/rooms`, body, { headers: this.headers() }).subscribe({
      next: (room: unknown) => {
        if (version !== this.roomCreationVersion) return;
        this.uploadRoomPhotos(room as Room, version, publish);
      },
      error: (error) => {
        if (version !== this.roomCreationVersion) return;
        this.addingRoom.set(false);
        if(error.status===409&&error.error?.code==='DUPLICATE_ROOM_NUMBER'||/rooms_boarding_house_id_room_number_key/.test(error.error?.message||''))this.invalidNewRoom('This property already has that room number. Choose another number or edit the existing room.','[name="roomNumber"]');
        else this.roomCreationError.set(error.status>=500?'Could not add the room. Please try again.':error.error?.message||'Could not add the room. Please try again.');
      },
    });
  }

  async onRoomPhotosSelected(event:Event):Promise<void>{
    const input=event.target as HTMLInputElement,photos=Array.from(input.files??[]);input.value='';
    if(!photos.length||this.addingRoom()||this.readingRoomPhotos())return;
    const error=photos.map(photoSelectionError).find(Boolean);if(error||photos.length>5){this.roomPhotoError=error||'Choose up to 5 photos for this room.';return;}
    const version=++this.roomPhotoSelectionVersion;this.roomPhotoError='';
    const selected=(prepared:File[])=>{this.roomPhotoPreviews.forEach(url=>URL.revokeObjectURL(url));this.roomPhotos=prepared;this.roomPhotoPreviews=prepared.map(file=>URL.createObjectURL(file));};
    if(photos.every(file=>file.size<=1024*1024)){selected(photos);return;}
    this.readingRoomPhotos.set(true);
    try{const prepared=await Promise.all(photos.map(file=>preparePhoto(file)));if(version===this.roomPhotoSelectionVersion&&!this.dataDestroyRef.destroyed)selected(prepared);}
    catch(error){if(version===this.roomPhotoSelectionVersion&&!this.dataDestroyRef.destroyed)this.roomPhotoError=photoPreparationError(error);}
    finally{if(version===this.roomPhotoSelectionVersion&&!this.dataDestroyRef.destroyed)this.readingRoomPhotos.set(false);}
  }

  private uploadRoomPhotos(room: Room, version: number, publish: boolean): void {
    const photos = [...this.roomPhotos];
    const failed: File[] = [];
    const requests = photos.map(photo => {
      const formData = new FormData();
      formData.append('imageType', 'room');
      formData.append('roomId', String(room.id));
      formData.append('altText', 'Room ' + room.room_number);
      formData.append('image', photo);
      return this.http.post<{file_url?: string}>(this.api + '/images', formData, {headers: this.headers()}).pipe(
        timeout(60_000),
        tap(image => { if (!image?.file_url) failed.push(photo); }),
        catchError(() => { failed.push(photo); return of(null); }),
      );
    });
    from(requests).pipe(
      concatMap(request => request),
      toArray(),
      concatMap(images => {
        const saved = {
          ...room,
          is_public: false,
          image_urls: [...(room.image_urls ?? []), ...images.flatMap(image => image?.file_url ? [image.file_url] : [])],
        };
        const uploadError = failed.length
          ? failed.length + ' of ' + photos.length + ' photos could not be uploaded.'
          : '';
        if (!publish || uploadError) return of({ saved, error: uploadError });
        return this.http.put<Room>(this.api + '/rooms/' + room.id, { isPublic: true }, { headers: this.headers() }).pipe(
          timeout(60_000),
          map(published => ({ saved: { ...saved, ...published, image_urls: saved.image_urls }, error: '' })),
          catchError(error => of({ saved, error: error.error?.message || 'Could not confirm publication.' })),
        );
      }),
      takeUntilDestroyed(this.dataDestroyRef),
    ).subscribe(({ saved, error }) => {
      if (version !== this.roomCreationVersion) return;
      this.rooms.update(rooms => [saved, ...rooms.filter(item => String(item.id) !== String(saved.id))]);
      this.addingRoom.set(false);
      this.resetNewRoomDraft();
      this.showAddRoomCard.set(false);
      if (error) {
        this.updateRoom(saved);
        this.editRoomForm.isPublic = publish;
        this.editRoomPhotos = failed;
        this.editRoomPhotoPreviews = failed.map(photo => URL.createObjectURL(photo));
        this.roomEditorError.set((publish ? 'Room saved to inventory. ' : 'Room added. ') + error + ' Review and save changes to retry.');
      } else this.showNotice('Room added.', true, 'rooms');
      this.load();
    });
  }

  async onEditRoomPhotosSelected(event:Event):Promise<void>{
    const input=event.target as HTMLInputElement,photos=Array.from(input.files??[]);input.value='';
    if(!photos.length||this.savingRoom()||this.readingRoomPhotos())return;
    const error=photos.map(photoSelectionError).find(Boolean);
    const room=this.editingRoom();const existing=room?this.editorRoomPhotos(room).length:0;
    if(error||existing+this.editRoomPhotos.length+photos.length>5){this.roomEditorError.set(error||'Choose up to 5 photos for this room.');return;}
    const version=++this.roomPhotoSelectionVersion,session=this.editorSessionVersion;this.roomEditorError.set('');
    const selected=(prepared:File[])=>{this.editRoomPhotos=[...this.editRoomPhotos,...prepared];this.editRoomPhotoPreviews=[...this.editRoomPhotoPreviews,...prepared.map(file=>URL.createObjectURL(file))];};
    if(photos.every(file=>file.size<=1024*1024)){selected(photos);return;}
    this.readingRoomPhotos.set(true);
    try{const prepared=await Promise.all(photos.map(file=>preparePhoto(file)));if(version===this.roomPhotoSelectionVersion&&session===this.editorSessionVersion&&!this.dataDestroyRef.destroyed)selected(prepared);}
    catch(error){if(version===this.roomPhotoSelectionVersion&&session===this.editorSessionVersion&&!this.dataDestroyRef.destroyed)this.roomEditorError.set(photoPreparationError(error));}
    finally{if(version===this.roomPhotoSelectionVersion&&!this.dataDestroyRef.destroyed)this.readingRoomPhotos.set(false);}
  }

  editorRoomPhotos(room: Room): { fileUrl: string; displayUrl: string }[] {
    return (room.image_urls ?? [])
      .filter((fileUrl) => !this.removedRoomPhotoUrls.includes(fileUrl))
      .map((fileUrl) => ({ fileUrl, displayUrl: this.toImageUrl(fileUrl) }));
  }

  removeExistingRoomPhoto(fileUrl: string): void {
    this.removedRoomPhotoUrls = [...this.removedRoomPhotoUrls, fileUrl];
  }

  removeNewRoomPhoto(index: number, creating = false): void {
    if(this.readingRoomPhotos())return;
    if (creating && this.addingRoom()) return;
    const photos = creating ? this.roomPhotos : this.editRoomPhotos;
    const previews = creating ? this.roomPhotoPreviews : this.editRoomPhotoPreviews;
    if (!Number.isInteger(index) || index < 0 || index >= photos.length) return;
    URL.revokeObjectURL(previews[index]);
    photos.splice(index, 1); previews.splice(index, 1);
  }
  updateProperty(property: Property): void {
    if (this.savingProperty()) return;
    this.editorDecision.set(null);
    this.propertyEditorTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.propertyPhotoReadVersion++;
    this.readingPropertyPhotos.set(false);
    this.propertyEditorError.set('');
    this.confirmingPropertySave.set(false);
    this.editPropertyPhotos.set([...(property.property_images ?? [])]);
    this.editPropertyForm = {
      name: property.name,
      description: property.description ?? '',
      addressLine: property.address_line ?? '',
      barangay: property.barangay,
      municipality: 'Kalibo',
      province: 'Aklan',
      contactNumber: property.contact_number ?? '',
      email: property.email ?? '',
      rules: property.rules ?? '',
    };
    this.editingProperty.set(property);
    this.propertyEditInitial = this.propertyDraftValues();
    this.queuePropertyEditorFocus('input[name="editPropertyName"]');
  }

  closePropertyEditor(discard = false): void {
    if (this.savingProperty()) return;
    if (!discard && this.propertyHasChanges()) { this.confirmingPropertySave.set(false); this.editorDecision.set({editor:'property',action:'discard'}); return; }
    this.editorDecision.set(null); this.propertyEditInitial = null;
    this.propertyPhotoReadVersion++;
    this.readingPropertyPhotos.set(false);
    this.editPropertyPhotos.set([]);
    this.propertyEditorError.set('');
    this.confirmingPropertySave.set(false);
    this.editingProperty.set(null);
    if (this.propertyEditorUiTimer) clearTimeout(this.propertyEditorUiTimer);
    this.propertyEditorTrigger?.focus();
  }

  requestPropertySave(): void {
    if (!this.canSubmitPropertyEdit() || this.savingProperty() || this.readingPropertyPhotos()) return;
    this.propertyEditorError.set('');
    if (!this.editPropertyForm.name.trim() || !this.editPropertyForm.addressLine.trim() || !this.editPropertyForm.barangay.trim()) {
      this.propertyEditorError.set('Property name, address, and barangay are required.');
      return;
    }
    if ((this.propertyPhotosChanged() || this.editingProperty()?.status === 'rejected') && !this.editPropertyPhotos().length) {
      this.propertyEditorError.set('Keep at least one property photo before saving.');
      return;
    }
    if (!this.confirmingPropertySave()) {
      this.confirmingPropertySave.set(true);
      this.editorDecision.set({editor:'property',action:'save'});
    }
  }

  private queuePropertyEditorFocus(selector: string): void {
    if (this.propertyEditorUiTimer) clearTimeout(this.propertyEditorUiTimer);
    this.propertyEditorUiTimer = setTimeout(() => {
      const control = document.querySelector<HTMLElement>(`.property-edit-card ${selector}`);
      control?.scrollIntoView?.({ block: 'nearest' });
      control?.focus();
    });
  }

  propertyPhotosChanged(): boolean {
    return JSON.stringify(this.editPropertyPhotos()) !== JSON.stringify(this.editingProperty()?.property_images ?? []);
  }
  setEditPropertyCover(index: number): void {
    if(this.savingProperty()||this.readingPropertyPhotos())return;
    this.editPropertyPhotos.update(photos=>[photos[index],...photos.filter((_,i)=>i!==index)]);
    this.confirmingPropertySave.set(false);
  }
  removeEditPropertyPhoto(index: number): void {
    if (this.savingProperty() || this.readingPropertyPhotos()) return;
    this.editPropertyPhotos.update(photos => photos.filter((_, photoIndex) => photoIndex !== index));
    this.propertyEditorError.set('');
    this.confirmingPropertySave.set(false);
  }
  async onEditPropertyPhotosSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || !this.editingProperty() || this.savingProperty() || this.readingPropertyPhotos()) return;
    if(files.some(photoSelectionError)){this.propertyEditorError.set(files.map(photoSelectionError).find(Boolean)!);return;}
    this.propertyEditorError.set('');
    if (files.length + this.editPropertyPhotos().length > 5 || files.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) )) {
      this.propertyEditorError.set('Choose JPG, PNG, or WebP photos and 5 photos total.');
      return;
    }
    const version = ++this.propertyPhotoReadVersion;
    this.readingPropertyPhotos.set(true);
    this.confirmingPropertySave.set(false);
    try {
      const photos = await Promise.all(files.map(file => photoDataUrl(file, 5 * 1024 * 1024)));
      if (version === this.propertyPhotoReadVersion) this.editPropertyPhotos.update(current => [...current, ...photos]);
    } catch(error) {
      if (version === this.propertyPhotoReadVersion) this.propertyEditorError.set(photoPreparationError(error));
    } finally {
      if (version === this.propertyPhotoReadVersion) this.readingPropertyPhotos.set(false);
    }
  }

  savePropertyChanges(): void {
    const property = this.editingProperty();
    if (!property || !this.canSubmitPropertyEdit() || !this.confirmingPropertySave() || this.editorDecision()?.action !== 'save' || this.savingProperty() || this.readingPropertyPhotos()) return;
    this.requestPropertySave();
    if (this.propertyEditorError()) return;
    this.savingProperty.set(true);
    const resubmitting = property.status === 'rejected';
    const session = this.editorSessionVersion;
    this.http.put<Property>(
      `${this.api}/boarding-houses/${property.id}`,
      {
        ...this.editPropertyForm,
        municipality: 'Kalibo',
        province: 'Aklan',
        name: this.editPropertyForm.name.trim(),
        addressLine: this.editPropertyForm.addressLine.trim(),
        barangay: this.editPropertyForm.barangay.trim(),
        ...(resubmitting ? { resubmitForReview:true, expectedReviewRevision:property.review_revision ?? 0 } : {}),
        ...(this.propertyPhotosChanged() ? { propertyImages: [...this.editPropertyPhotos()] } : {}),
      },
      { headers: this.headers() },
    ).subscribe({
      next: (updated) => {
        if (session !== this.editorSessionVersion) return;
        this.savingProperty.set(false);
        this.properties.update(properties => properties.map(item => item.id === property.id ? updated : item));
        if (this.selectedProperty()?.id === property.id) { this.selectedProperty.set(updated); this.propertyPhotoIndex.set(0); }
        this.showPropertySuccess(resubmitting ? 'Property resubmitted for admin review.' : 'Property changes saved successfully.');
        this.closePropertyEditor(true);
        this.load();
      },
      error: (error) => { if (session !== this.editorSessionVersion) return; this.savingProperty.set(false); this.editorDecision.set(null); this.confirmingPropertySave.set(false); this.propertyEditorError.set(error.error?.message ?? 'Could not update property. Your changes have been kept so you can retry.'); this.queuePropertyEditorFocus('.property-editor-footer button'); },
    });
  }

  closePropertySuccess(): void {
    if (this.propertySuccessTimer) clearTimeout(this.propertySuccessTimer);
    this.propertySuccessMessage.set('');
  }

  private showPropertySuccess(message: string): void {
    if (this.propertySuccessTimer) clearTimeout(this.propertySuccessTimer);
    this.propertySuccessMessage.set(message);
    this.propertySuccessTimer = setTimeout(() => this.propertySuccessMessage.set(''), NOTIFICATION_DURATION_MS);
  }
  deleteProperty(property:Property,event?:Event): void {
    if (this.user.role === 'admin') { this.requestAdminPropertyAction(property,'delete',event); return; }
    if (this.user.role !== 'owner' || this.deletingProperty() || !Number.isSafeInteger(Number(property.id)) || Number(property.id) <= 0) return;
    this.ownerPropertyDeleteTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.closePropertySuccess(); this.closeDetails(); this.propertyDeleteError.set(''); this.propertyDeleteCheck.set(null); this.propertyPendingDelete.set({...property});
    this.checkOwnerPropertyDeletion();
  }
  checkOwnerPropertyDeletion(): void {
    const property=this.propertyPendingDelete();
    if(!property || this.user.role!=='owner' || this.deletingProperty())return;
    const version=++this.ownerPropertyDeleteVersion;this.checkingPropertyDelete.set(true);this.propertyDeleteCheck.set(null);this.propertyDeleteError.set('');
    this.http.get<{property:Partial<Property>;canDelete:boolean;linkedRecordCounts:Record<string,number|string>}>(`${this.api}/boarding-houses/owner/${property.id}/deletion-check`,{headers:this.headers()}).pipe(takeUntilDestroyed(this.dataDestroyRef)).subscribe({
      next:check=>{
        if(version!==this.ownerPropertyDeleteVersion || this.propertyPendingDelete()?.id!==property.id)return;
        this.checkingPropertyDelete.set(false);
        if(typeof check.canDelete!=='boolean' || !check.linkedRecordCounts){this.propertyDeleteError.set('Could not verify linked records. Please retry.');return;}
        this.propertyDeleteCheck.set(check);this.propertyPendingDelete.set({...property,...check.property});
        this.focusPropertyDeleteControl(check.canDelete?'.delete-property-cancel':'.owner-property-delete-close');
      },
      error:()=>{if(version!==this.ownerPropertyDeleteVersion)return;this.checkingPropertyDelete.set(false);this.propertyDeleteError.set('Could not check linked records. Nothing was deleted. Please retry.');this.focusPropertyDeleteControl('.owner-property-delete-retry');},
    });
  }
  cancelPropertyDelete(): void {
    if(this.deletingProperty())return;
    this.ownerPropertyDeleteVersion++;this.checkingPropertyDelete.set(false);this.propertyPendingDelete.set(null);this.propertyDeleteCheck.set(null);this.propertyDeleteError.set('');this.restorePropertyDeleteFocus();
  }
  confirmPropertyDelete(): void {
    const property=this.propertyPendingDelete();
    if(!property || this.user.role!=='owner' || this.deletingProperty() || this.checkingPropertyDelete() || this.propertyDeleteCheck()?.canDelete!==true)return;
    const version=++this.ownerPropertyDeleteVersion;this.deletingProperty.set(true);this.propertyDeleteError.set('');
    this.http.delete(`${this.api}/boarding-houses/${property.id}`,{headers:this.headers(),body:{confirmDeletion:true,expectedStatus:property.status,expectedOwnerDeactivated:property.owner_deactivated===true}}).pipe(takeUntilDestroyed(this.dataDestroyRef)).subscribe({
      next:()=>{
        if(version!==this.ownerPropertyDeleteVersion)return;
        this.ownerPropertyDeleteVersion++;this.deletingProperty.set(false);this.propertyPendingDelete.set(null);this.propertyDeleteCheck.set(null);
        this.properties.update(properties=>properties.filter(item=>String(item.id)!==String(property.id)));
        this.rooms.update(rooms=>rooms.filter(room=>String(room.boarding_house_id)!==String(property.id)));
        this.showNotice(`Property ${property.name} was deleted.`,false,'properties');this.restorePropertyDeleteFocus();this.load();
      },
      error:error=>{
        if(version!==this.ownerPropertyDeleteVersion)return;
        this.deletingProperty.set(false);
        if(error.error?.code==='PROPERTY_HAS_LINKED_RECORDS' && error.error?.linkedRecordCounts){
          this.propertyDeleteCheck.set({property:error.error.property||{},canDelete:false,linkedRecordCounts:error.error.linkedRecordCounts});
          this.propertyPendingDelete.set({...property,...error.error.property});
        }else this.propertyDeleteCheck.set(null);
        const message=String(error.error?.message||'');
        this.propertyDeleteError.set(/foreign key|violates.*constraint|still referenced/i.test(message)?'Linked history prevents deletion. Deactivate this property instead.':error.status>=500?'Could not delete this property. Check linked records before retrying.':message||'Could not delete this property. Please retry.');
        this.focusPropertyDeleteControl('.delete-property-error');
      },
    });
  }
  requestOwnerPropertyAvailability(property:Property): void {
    if(this.user.role!=='owner' || this.changingOwnerPropertyAvailability() || this.deletingProperty())return;
    if(!this.propertyPendingDelete())this.ownerPropertyDeleteTrigger=document.activeElement instanceof HTMLElement?document.activeElement:undefined;
    this.closePropertySuccess();this.cancelPropertyDelete();this.closeDetails();this.ownerPropertyAvailabilityError.set('');
    this.ownerPropertyAvailabilityChange.set({property:{...property},active:property.owner_deactivated===true});
  }
  closeOwnerPropertyAvailability(): void {
    if(this.changingOwnerPropertyAvailability())return;
    this.ownerPropertyAvailabilityChange.set(null);this.ownerPropertyAvailabilityError.set('');this.restorePropertyDeleteFocus();
  }
  confirmOwnerPropertyAvailability(): void {
    const action=this.ownerPropertyAvailabilityChange();
    if(!action || this.user.role!=='owner' || this.changingOwnerPropertyAvailability())return;
    const version=++this.ownerPropertyAvailabilityVersion;this.changingOwnerPropertyAvailability.set(true);this.ownerPropertyAvailabilityError.set('');
    this.http.post<Property>(`${this.api}/boarding-houses/owner/${action.property.id}/availability`,{active:action.active,expectedStatus:action.property.status,expectedOwnerDeactivated:action.property.owner_deactivated===true,confirmChange:true},{headers:this.headers()}).pipe(takeUntilDestroyed(this.dataDestroyRef)).subscribe({
      next:updated=>{
        if(version!==this.ownerPropertyAvailabilityVersion)return;
        this.ownerPropertyDeleteVersion++;this.changingOwnerPropertyAvailability.set(false);this.ownerPropertyAvailabilityChange.set(null);
        this.properties.update(properties=>properties.map(property=>property.id===updated.id?{...property,...updated}:property));
        this.showPropertySuccess(action.active?'Property reactivated.':'Property deactivated. Existing records are preserved.');this.restorePropertyDeleteFocus();this.load();
      },
      error:error=>{if(version!==this.ownerPropertyAvailabilityVersion)return;this.changingOwnerPropertyAvailability.set(false);this.ownerPropertyAvailabilityError.set(error.status>=500?'Could not confirm the change. Close this card and refresh before retrying.':error.error?.message||'Could not change property availability.');},
    });
  }
  private focusPropertyDeleteControl(selector:string): void {
    if (this.ownerPropertyDeleteTimer) clearTimeout(this.ownerPropertyDeleteTimer);
    this.ownerPropertyDeleteTimer = setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(),0);
  }
  private restorePropertyDeleteFocus(): void {
    if (this.ownerPropertyDeleteTimer) clearTimeout(this.ownerPropertyDeleteTimer);
    this.ownerPropertyDeleteTimer = setTimeout(() => { if (this.ownerPropertyDeleteTrigger?.isConnected) this.ownerPropertyDeleteTrigger.focus(); else document.querySelector<HTMLElement>('.owner-inventory-card .property-card-grid')?.focus(); },0);
  }
  @HostListener('document:keydown',['$event'])
  trapPropertyDeleteFocus(event:KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.propertyPendingDelete()) return;
    const modal = document.querySelector<HTMLElement>('.delete-property-confirmation');
    const buttons = [...(modal?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])];
    const first = buttons[0],last = buttons.at(-1);
    if (!first) { event.preventDefault(); modal?.focus(); }
    else if (!buttons.includes(document.activeElement as HTMLButtonElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  propertyImageSrc(property: Property): string | null {
    const image = property.property_images?.[0];
    return image ? (image.startsWith('http') || image.startsWith('data:') ? image : `http://localhost:5000${image}`) : null;
  }
  propertyRoomCount(property: Property): number { return this.rooms().filter((room) => Number(room.boarding_house_id) === Number(property.id)).length; }
  propertyAvailableRoomCount(property: Property): number { return this.rooms().filter((room) => Number(room.boarding_house_id) === Number(property.id) && this.roomDisplayStatus(room) === 'available').length; }
  propertyPendingBookingCount(property: Property): number {
    const roomIds = new Set(this.rooms().filter((room) => Number(room.boarding_house_id) === Number(property.id)).map((room) => room.id));
    return this.bookings().filter((booking) => roomIds.has((booking as Booking & { room_id?: number }).room_id ?? -1) && booking.status === 'pending').length;
  }
  togglePropertyMenu(property: Property): void { this.propertyMenuId.update((id) => id === property.id ? null : property.id); }
  managePropertyRooms(property: Property): void {
    if (this.user.role !== 'owner') return;
    this.propertyMenuId.set(null);
    this.setOwnerRoomFilters({ ...defaultRoomInventoryFilters(), property: String(property.id) });
    this.go('rooms');
  }
  propertyRecordKey(property: Property, event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || !['Enter',' '].includes(event.key)) return;
    event.preventDefault(); this.viewProperty(property,event);
  }
  viewProperty(property:Property,event?:Event): void {
    if (this.user.role === 'admin') this.activity.open('property', Number(property.id));
    if (this.user.role === 'owner') this.ownerRoomDetailsTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.selectedRoom.set(null); this.propertyPhotoIndex.set(0); this.selectedProperty.set(property);
    if (this.user.role === 'owner') this.focusRoomDetailsControl('.owner-property-details .admin-property-details-close');
    if (this.user.role === 'admin') { this.adminPropertyDetailsTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : undefined; this.closeAdminPropertyMenu(); this.focusAdminPropertyControl('.admin-property-details-close'); }
  }

  adminPropertyBarangays(): { value:string;label:string }[] {
    const locations = new Map<string,string>();
    for (const property of this.properties()) {
      const name = property.barangay?.trim();
      if (name && !locations.has(name.toLocaleLowerCase())) locations.set(name.toLocaleLowerCase(),name);
    }
    // Keep a selected location available if a background refresh removes its last record.
    if (this.adminPropertyBarangayFilter !== 'all' && !locations.has(this.adminPropertyBarangayFilter)) locations.set(this.adminPropertyBarangayFilter,this.adminPropertyBarangayFilter);
    return Array.from(locations,([value,label]) => ({ value,label })).sort((a,b) => a.label.localeCompare(b.label));
  }
  filteredAdminProperties(): Property[] {
    const query = this.adminPropertySearchQuery.trim().toLocaleLowerCase();
    return this.properties().filter(property =>
      (this.adminPropertyStatusFilter === 'all' || property.status === this.adminPropertyStatusFilter) &&
      (this.adminPropertyBarangayFilter === 'all' || property.barangay?.trim().toLocaleLowerCase() === this.adminPropertyBarangayFilter) &&
      (!query || [property.name,property.owner_name,property.owner_email,property.email,property.contact_number,this.adminPropertyLocation(property)].some(value => value?.toLocaleLowerCase().includes(query)))
    );
  }
  onAdminPropertyFiltersChanged(): void {
    this.closeAdminPropertyMenu();
    const records = document.querySelector<HTMLElement>('.admin-properties-grid');
    if (records) records.scrollTop = 0;
  }
  clearAdminPropertySearch(): void {
    this.adminPropertySearchQuery = ''; this.onAdminPropertyFiltersChanged();
    document.getElementById('admin-properties-search')?.focus();
  }
  adminPropertyStatusLabel(property:Property): string { return property.status === 'approved' ? 'Active' : property.status === 'suspended' ? 'Inactive' : property.status === 'pending' ? 'Pending review' : property.status === 'rejected' ? 'Rejected' : property.status; }
  adminPropertyLocation(property:Property): string { return [property.address_line,property.barangay,property.municipality,property.province].filter(Boolean).join(', '); }
  markAdminPropertyImageFailed(url:string): void { this.failedAdminPropertyImages.update(urls => new Set([...urls,url])); }
  openAdminPropertyMenu(event:Event,property:Property): void {
    event.stopPropagation(); if (this.user.role !== 'admin' || this.savingAdminProperty() || !(event.currentTarget instanceof HTMLElement)) return;
    if (this.adminPropertyMenu()?.property.id === property.id) { this.closeAdminPropertyMenu(true); return; }
    this.adminPropertyMenuTrigger = event.currentTarget; const rect = event.currentTarget.getBoundingClientRect();
    this.adminPropertyMenu.set({ property,left:Math.max(8,Math.min(rect.right-200,window.innerWidth-208)),top:Math.max(8,rect.bottom+110 < window.innerHeight ? rect.bottom+5 : rect.top-105) });
    this.focusAdminPropertyControl('.admin-property-menu button');
  }
  closeAdminPropertyMenu(restore = false): void { this.adminPropertyMenu.set(null); if (restore) this.focusAdminPropertyTrigger(this.adminPropertyMenuTrigger); }
  onAdminPropertyMenuKeydown(event: KeyboardEvent): void {
    if (!['ArrowDown','ArrowUp','Home','End','Tab'].includes(event.key)) return;
    if (event.key === 'Tab') { this.closeAdminPropertyMenu(true); return; }
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.admin-property-menu button'));
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length].focus();
  }
  private focusAdminPropertyControl(selector:string): void { if (this.adminPropertyTimer) clearTimeout(this.adminPropertyTimer); this.adminPropertyTimer = setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(),0); }
  private focusAdminPropertyTrigger(trigger?:HTMLElement): void { if (this.adminPropertyTimer) clearTimeout(this.adminPropertyTimer); this.adminPropertyTimer = setTimeout(() => { if (trigger?.isConnected) trigger.focus(); else document.querySelector<HTMLElement>('.admin-properties-grid')?.focus(); },0); }
  requestAdminPropertyAction(property:Property,kind:AdminPropertyActionKind,event?:Event): void {
    event?.stopPropagation();
    if (this.user.role !== 'admin' || this.savingAdminProperty() || !Number.isSafeInteger(Number(property.id)) || Number(property.id) <= 0) return;
    if ((['approve','reject'].includes(kind) && property.status !== 'pending') || (kind === 'activate' && property.status !== 'suspended') || (kind === 'deactivate' && property.status !== 'approved')) return;
    this.adminPropertyActionTrigger = this.selectedProperty() ? this.adminPropertyDetailsTrigger : this.adminPropertyMenu() ? this.adminPropertyMenuTrigger : event?.currentTarget instanceof HTMLElement ? event.currentTarget : this.adminPropertyActionTrigger;
    this.closeAdminPropertyMenu(); this.selectedProperty.set(null); this.selectedRoom.set(null); this.adminPropertyError.set(''); this.adminPropertyDeleteCheck.set(null); this.adminPropertyDeleteAcknowledged = false;
    this.adminPropertyRejectionReason.set('');
    this.adminPropertyAction.set({ property:{ ...property },kind }); this.checkingAdminProperty.set(kind === 'delete');
    const version = ++this.adminPropertyMutationVersion;
    this.focusAdminPropertyControl('.admin-property-action-cancel');
    if (kind !== 'delete') return;
    this.http.get<AdminPropertyDeletionCheck>(`${this.api}/boarding-houses/manage/${property.id}/deletion-check`,{ headers:this.headers() }).subscribe({
      next: check => { if (version !== this.adminPropertyMutationVersion) return; this.checkingAdminProperty.set(false); this.adminPropertyDeleteCheck.set(check); this.adminPropertyAction.set({ property:{ ...property,...check.property },kind }); this.focusAdminPropertyControl(check.canDelete ? '.admin-property-action-cancel' : '.admin-property-blocked'); },
      error: error => { if (version !== this.adminPropertyMutationVersion) return; this.checkingAdminProperty.set(false); this.adminPropertyError.set(error.error?.message ?? 'Could not check linked records. No property was changed.'); },
    });
  }
  cancelAdminPropertyAction(): void {
    if (this.savingAdminProperty()) return; this.adminPropertyMutationVersion++; this.adminPropertyAction.set(null); this.checkingAdminProperty.set(false); this.adminPropertyDeleteCheck.set(null); this.adminPropertyDeleteAcknowledged = false; this.adminPropertyError.set(''); this.focusAdminPropertyTrigger(this.adminPropertyActionTrigger);
  }
  adminPropertyActionTitle(kind:AdminPropertyActionKind): string { return ({ approve:'Approve property?',reject:'Reject property listing?',activate:'Activate property?',deactivate:'Deactivate property?',delete:'Delete property?' })[kind]; }
  adminPropertyActionLabel(kind:AdminPropertyActionKind): string { return ({ approve:'Approve property',reject:'Reject listing',activate:'Activate property',deactivate:'Deactivate property',delete:'Delete' })[kind]; }
  adminPropertyLinkedRecords(): { label:string;count:number }[] { return Object.entries(this.adminPropertyDeleteCheck()?.linkedRecordCounts || {}).filter(([,count]) => Number(count) > 0).map(([label,count]) => ({ label,count:Number(count) })); }
  confirmAdminPropertyAction(): void {
    const action = this.adminPropertyAction(); if (this.user.role !== 'admin' || !action || this.savingAdminProperty() || this.checkingAdminProperty()) return;
    if (action.kind === 'delete' && (!this.adminPropertyDeleteCheck()?.canDelete || !this.adminPropertyDeleteAcknowledged)) return;
    const rejectionReason = this.adminPropertyRejectionReason().trim();
    if (action.kind === 'reject' && (rejectionReason.length < 5 || rejectionReason.length > 500)) return;
    const version = ++this.adminPropertyMutationVersion; this.savingAdminProperty.set(true); this.adminPropertyError.set('');
    const request = action.kind === 'delete'
      ? this.http.delete<Property>(`${this.api}/boarding-houses/manage/${action.property.id}`,{ headers:this.headers(),body:{ confirmDeletion:true,expectedStatus:action.property.status } })
      : this.http.post<Property>(`${this.api}/boarding-houses/manage/${action.property.id}/status`,{ status:action.kind === 'reject' ? 'rejected' : action.kind === 'deactivate' ? 'suspended' : 'approved',expectedStatus:action.property.status,expectedReviewRevision:action.property.review_revision ?? 0,confirmChange:true,...(action.kind === 'reject' ? {rejectionReason} : {}) },{ headers:this.headers() });
    request.subscribe({
      next: updated => {
        if (version !== this.adminPropertyMutationVersion) return; this.adminPropertyMutationVersion++; this.savingAdminProperty.set(false);
        this.properties.update(properties => action.kind === 'delete' ? properties.filter(property => String(property.id) !== String(action.property.id)) : properties.map(property => String(property.id) === String(action.property.id) ? { ...property,...updated } : property));
        this.adminPropertyAction.set(null); this.adminPropertyDeleteCheck.set(null); this.adminPropertyDeleteAcknowledged = false;
        const result = ({ approve:'approved',reject:'returned to the owner for changes',activate:'activated',deactivate:'deactivated',delete:'permanently deleted' })[action.kind];
        this.showNotice(`Property ${result}.${action.kind === 'deactivate' ? ' Existing leases and payments are preserved.' : ''}`,false,'properties'); this.focusAdminPropertyTrigger(this.adminPropertyActionTrigger);
      },
      error: error => {
        if (version !== this.adminPropertyMutationVersion) return; this.savingAdminProperty.set(false); this.adminPropertyDeleteAcknowledged = false; this.adminPropertyError.set(error.error?.message ?? 'Could not confirm the property change. Refresh before retrying.');
        if (error.error?.code === 'PROPERTY_HAS_LINKED_RECORDS') { this.adminPropertyDeleteCheck.set({ property:action.property,canDelete:false,linkedRecordCounts:error.error.linkedRecordCounts || {} }); this.focusAdminPropertyControl('.admin-property-blocked'); }
      },
    });
  }
  @HostListener('document:keydown',['$event'])
  trapAdminPropertyFocus(event:KeyboardEvent): void {
    if (event.key !== 'Tab' || this.selectedDocument() || this.adminPropertyMenu() || this.user.role !== 'admin' || (!this.adminPropertyAction() && !this.selectedProperty())) return;
    const modal = document.querySelector<HTMLElement>(this.adminPropertyAction() ? '.admin-property-action-dialog' : '.admin-property-details');
    const controls = [...(modal?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary,a[href],[tabindex="0"]') || [])].filter(control => control.getClientRects().length);
    const first = controls[0],last = controls.at(-1);
    if (!first) { event.preventDefault(); modal?.focus(); } else if (!controls.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  }
  propertyImageUrls(property: Property): string[] {
    return (property.property_images ?? []).filter(image => typeof image === 'string' && !!image.trim()).map((image) => image.startsWith('http') || image.startsWith('data:') ? image : `http://localhost:5000${image}`);
  }
  previousPropertyPhoto(property: Property): void {
    const images = this.propertyImageUrls(property);
    if (images.length) this.propertyPhotoIndex.update((index) => (index - 1 + images.length) % images.length);
  }
  nextPropertyPhoto(property: Property): void {
    const images = this.propertyImageUrls(property);
    if (images.length) this.propertyPhotoIndex.update((index) => (index + 1) % images.length);
  }
  viewRoom(room: Room,event?:Event): void {
    this.ownerRoomDetailsTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.selectedProperty.set(null);
    this.roomPhotoIndex.set(0);
    this.roomDescriptionExpanded.set(false);
    this.selectedRoom.set(room);
    if (this.user.role === 'owner') this.focusRoomDetailsControl('.owner-room-details > .modal-close');
  }
  roomImageSrc(room: Room): string | null {
    return this.roomImageUrls(room)[0] ?? null;
  }
  roomImageUrls(room: Room): string[] {
    return (room.image_urls ?? []).map((imageUrl) => this.toImageUrl(imageUrl));
  }
  toImageUrl(imageUrl: string): string {
    return imageUrl.startsWith('http') || imageUrl.startsWith('data:') ? imageUrl : `http://localhost:5000${imageUrl}`;
  }
  previousRoomPhoto(room: Room): void {
    const photos = this.roomImageUrls(room);
    if (!photos.length) return;
    this.roomPhotoIndex.update((index) => (index - 1 + photos.length) % photos.length);
  }
  nextRoomPhoto(room: Room): void {
    const photos = this.roomImageUrls(room);
    if (!photos.length) return;
    this.roomPhotoIndex.update((index) => (index + 1) % photos.length);
  }
  editSelectedRoom(room: Room): void {
    this.closeDetails(false);
    this.updateRoom(room);
  }
  deleteSelectedRoom(room: Room): void {
    this.closeDetails(false);
    this.requestRoomDelete(room);
    this.focusRoomDetailsControl('.delete-room-confirmation .modal-close');
  }
  roomTypeLabel(room: Room): string {
    return (room.room_type || 'standard').replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }
  roomDescriptionIsLong(room: Room): boolean {
    const text = room.description || '';
    return text.length > 180 || text.split(/\r?\n/).length > 4;
  }
  roomDisplayStatus(room: Room): string {
    return room.status === 'available' && Number(room.capacity) > 0 && roomCapacityState(room).available === 0 ? 'occupied' : room.status;
  }
  closeDetails(restoreFocus = true): void {
    const restore = restoreFocus && this.user.role === 'admin' && !!this.selectedProperty();
    const restoreRoom = restoreFocus && this.user.role === 'owner' && !!(this.selectedRoom() || this.selectedProperty());
    if (this.ownerRoomDetailsTimer) clearTimeout(this.ownerRoomDetailsTimer);
    if (restore) { this.selectedDocument.set(null); this.closeAdminPropertyMenu(); }
    this.selectedProperty.set(null); this.selectedRoom.set(null); this.propertyPhotoIndex.set(0); this.roomPhotoIndex.set(0);
    this.roomDescriptionExpanded.set(false);
    if (restore) this.focusAdminPropertyTrigger(this.adminPropertyDetailsTrigger);
    if (restoreRoom) this.ownerRoomDetailsTimer = setTimeout(() => { if (this.ownerRoomDetailsTrigger?.isConnected) this.ownerRoomDetailsTrigger.focus(); },0);
  }
  private focusRoomDetailsControl(selector:string): void {
    if (this.ownerRoomDetailsTimer) clearTimeout(this.ownerRoomDetailsTimer);
    this.ownerRoomDetailsTimer = setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(),0);
  }
  @HostListener('document:keydown',['$event'])
  trapOwnerRoomDetailsFocus(event:KeyboardEvent): void {
    if (event.key !== 'Tab' || this.user.role !== 'owner' || (!this.selectedRoom() && !this.selectedProperty() && !this.editingRoom() && !this.showAddRoomCard()) || this.editingProperty()) return;
    const modal = document.querySelector<HTMLElement>(this.showAddRoomCard() ? '.add-room-card' : this.editingRoom() ? '.room-editor' : this.selectedProperty() ? '.owner-property-details' : '.owner-room-details');
    const controls = [...(modal?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]') || [])].filter(control => control.getClientRects().length);
    const first = controls[0],last = controls.at(-1);
    if (!first) return;
    if (!controls.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  }
  viewAccount(account:User,event?:Event): void {
    if (this.user.role !== 'admin') return;
    this.activity.open('user', Number(account.id));
    this.accountDetailsTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.closeUserActions(); this.failedAccountImages.set(new Set()); this.documentPreviewFailed.set(false); this.selectedDocument.set(null); this.selectedAccount.set(account);
    this.focusAccountControl('.account-details-close');
    if(account.role==='owner'&&!Object.hasOwn(account,'business_documents'))this.http.get<User>(this.api+'/users/'+this.userReference(account),{headers:this.headers()}).pipe(takeUntilDestroyed(this.dataDestroyRef)).subscribe({next:detail=>{if(String(this.selectedAccount()?.id)===String(account.id))this.selectedAccount.set({...account,...detail});},error:()=>this.showNotice('Could not load account documents. Close and reopen the record to retry.',true)});
  }
  closeAccountDetails(): void {
    this.selectedAccount.set(null); this.selectedDocument.set(null); this.documentPreviewFailed.set(false);
    if (this.accountDetailsTimer) clearTimeout(this.accountDetailsTimer);
    this.accountDetailsTimer = setTimeout(() => { if (!this.ownerReview() && !this.pendingUserDeletion() && this.accountDetailsTrigger?.isConnected) this.accountDetailsTrigger.focus(); },0);
  }
  accountBusinessDocuments(account:User): string[] { return [...new Set([...(account.business_documents || []),account.permit_image].filter((url):url is string => typeof url === 'string' && !!url.trim()))]; }
  accountDocumentCount(account:User): number { return (account.government_id_image ? 1 : 0)+this.accountBusinessDocuments(account).length; }
  accountInitials(account:User): string { const words = account.full_name?.trim().split(/\s+/).filter(Boolean) || []; return (words.length > 1 ? words[0][0]+words.at(-1)![0] : (words[0] || account.email || '?').slice(0,2)).toUpperCase(); }
  accountRegistrationDate(account:User): string | null { return account.created_at && Number.isFinite(Date.parse(account.created_at)) ? account.created_at : null; }
  accountVerificationLabel(account:User): string { return account.owner_verification_status?.replace(/_/g,' ') || 'Not provided'; }
  markAccountImageFailed(url:string): void { this.failedAccountImages.update(urls => new Set([...urls,url])); }
  openDocument(imageUrl:string,label = 'Verification document',event?:Event): void {
    if ((!this.selectedAccount() && !this.selectedProperty()) || this.user.role !== 'admin' || !imageUrl) return;
    this.accountDocumentTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.documentPreviewFailed.set(false); this.selectedDocumentLabel.set(label); this.selectedDocument.set(imageUrl); this.focusAccountControl('.account-document-viewer .document-close');
  }
  closeDocument(): void {
    this.selectedDocument.set(null); this.documentPreviewFailed.set(false);
    if (this.accountDetailsTimer) clearTimeout(this.accountDetailsTimer);
    this.accountDetailsTimer = setTimeout(() => { if (this.accountDocumentTrigger?.isConnected) this.accountDocumentTrigger.focus(); },0);
  }
  private focusAccountControl(selector:string): void {
    if (this.accountDetailsTimer) clearTimeout(this.accountDetailsTimer);
    this.accountDetailsTimer = setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus(),0);
  }
  @HostListener('document:keydown',['$event'])
  trapAccountDetailsFocus(event:KeyboardEvent): void {
    if (event.key !== 'Tab' || (!this.selectedAccount() && !this.selectedDocument())) return;
    const modal = document.querySelector<HTMLElement>(this.selectedDocument() ? '.account-document-viewer-card' : '.account-review');
    const controls = [...(modal?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],[tabindex="0"]') || [])].filter(control => control.getClientRects().length);
    const first = controls[0],last = controls.at(-1);
    if (!first) { event.preventDefault(); modal?.focus(); }
    else if (!controls.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
  }
  updateRoom(room: Room): void {
    if (this.savingRoom() || this.readingRoomPhotos()) return;
    this.editorDecision.set(null); this.roomEditorError.set('');
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.owner-room-card')) this.ownerRoomDetailsTrigger = document.activeElement;
    this.confirmingRoomSave.set(false);
    const feeRoom=room as typeof room & {reservation_fee_cents?:number;reservation_refund_policy?:string;reservation_hold_hours?:number;reservation_policy_note?:string};
    this.editReservation={fee:String(Number(feeRoom.reservation_fee_cents||0)/100),policy:feeRoom.reservation_refund_policy||'refundable',hours:feeRoom.reservation_hold_hours||(room.room_type==='transient'?4:24),note:feeRoom.reservation_policy_note||''};
    this.editRoomForm = {
      roomNumber: room.room_number,
      roomType: room.room_type || 'single',
      description: room.description || '',
      monthlyRate:room.room_type==='transient'?(room.nightly_rate_cents?String(room.nightly_rate_cents/100):''):String(room.monthly_rate), depositMonths: depositMonthsFor(room) === null ? '' : String(depositMonthsFor(room)),
      capacity: String(room.whole_room_capacity ?? room.capacity),
      rentalMode: room.whole_room_capacity ? 'entire_room' : 'per_slot',
      status: room.status || 'available',
      isPublic:room.is_public!==false,
    };
    this.editRoomPhotos = [];
    this.editRoomPhotoPreviews = [];
    this.removedRoomPhotoUrls = [];
    this.editingRoom.set(room);
    this.roomEditInitial = this.roomDraftValues();
    this.focusRoomDetailsControl('.room-editor .modal-close');
  }

  closeRoomEditor(discard = false): void {
    if (this.savingRoom() || this.readingRoomPhotos()) return;
    if (!discard && this.roomHasChanges()) { this.confirmingRoomSave.set(false); this.editorDecision.set({editor:'room',action:'discard'}); return; }
    this.editorDecision.set(null); this.roomEditInitial = null; this.roomEditorError.set('');
    this.confirmingRoomSave.set(false);
    this.editRoomPhotoPreviews.forEach((preview) => URL.revokeObjectURL(preview));
    this.editRoomPhotos = [];
    this.editRoomPhotoPreviews = [];
    this.removedRoomPhotoUrls = [];
    this.editingRoom.set(null);
    if (this.ownerRoomDetailsTimer) clearTimeout(this.ownerRoomDetailsTimer);
    this.ownerRoomDetailsTimer = setTimeout(() => { if (this.ownerRoomDetailsTrigger?.isConnected) this.ownerRoomDetailsTrigger.focus(); },0);
  }

  roomPublicationNeedsPhoto(room: Room): boolean {
    return room.is_public === false && this.editRoomForm.isPublic &&
      !this.editorRoomPhotos(room).length && !this.editRoomPhotos.length;
  }

  requestRoomSave(): void {
    const room = this.editingRoom();
    if (!room || !this.roomHasChanges() || this.savingRoom() || this.readingRoomPhotos()) return;
    if (this.roomPublicationNeedsPhoto(room)) {
      this.roomEditorError.set('Add at least one room photo before making this listing public.');
      return;
    }
    if (!this.editRoomForm.roomNumber.trim() || !this.editRoomForm.monthlyRate || !this.editRoomForm.capacity) {
      this.fail('Room number, price, and capacity are required.');
      return;
    }
    if(this.editRoomForm.roomType==='transient'&&![2,4,6,12].includes(Number(this.editReservation.hours))){this.fail('Choose a payment window of 2, 4, 6, or 12 hours.');return;}
    this.confirmingRoomSave.set(true);
    this.roomEditorError.set(''); this.editorDecision.set({editor:'room',action:'save'});
  }

  cancelRoomSave(): void {
    this.cancelEditorDecision();
  }

  saveRoomChanges(): void {
    const room = this.editingRoom();
    if (!room || !this.roomHasChanges() || !this.confirmingRoomSave() || this.editorDecision()?.action !== 'save' || this.savingRoom() || this.readingRoomPhotos()) return;
    if (this.roomPublicationNeedsPhoto(room)) {
      this.roomSaveFailed('Add at least one room photo before making this listing public.');
      return;
    }
    this.savingRoom.set(true);
    const session = this.editorSessionVersion;
    const publish = room.is_public === false && this.editRoomForm.isPublic;
    const active = () => session === this.editorSessionVersion && !this.dataDestroyRef.destroyed;
    let detailsSaved = false;
    const saveDetails = this.http.put(
      `${this.api}/rooms/${room.id}`,
      {
        roomNumber: this.editRoomForm.roomNumber.trim(),
        roomType: this.editRoomForm.roomType,
        description: this.editRoomForm.description,
        ...this.reservationPayload(true),monthlyRate:this.editRoomForm.roomType==='transient'?0:+this.editRoomForm.monthlyRate, ...(this.editRoomForm.depositMonths === '' ? {} : {depositMonths: Number(this.editRoomForm.depositMonths)}),
        capacity: +this.editRoomForm.capacity,
        ...(this.editRoomForm.roomType === 'transient' ? {} : { rentalMode: this.editRoomForm.rentalMode }),
        status: this.editRoomForm.status,
        isPublic:this.editRoomForm.isPublic,
      },
      { headers: this.headers() },
    ).pipe(tap(() => { detailsSaved = true; }));
    const syncPhotos = this.syncEditedRoomPhotos(room, session);
    const save = publish
      ? syncPhotos.pipe(concatMap(() => saveDetails))
      : saveDetails.pipe(concatMap(() => syncPhotos));
    save.pipe(takeUntilDestroyed(this.dataDestroyRef)).subscribe({
      next: () => {
        if (!active()) return;
        this.savingRoom.set(false);
        this.showRoomSuccess('Room changes and photos saved successfully.');
        this.closeRoomEditor(true);
        this.load();
      },
      error: error => {
        if (!active()) return;
        const message = error.error?.message || 'Could not save all room changes.';
        const saved = detailsSaved ? 'Room details were saved. ' : '';
        const remaining = detailsSaved ? ' Your remaining photo changes are kept.' : ' Your unsaved room changes are kept.';
        this.roomSaveFailed(saved + message + remaining + ' Review and save again to retry.');
      },
    });
  }

  private roomSaveFailed(message: string): void {
    this.savingRoom.set(false); this.confirmingRoomSave.set(false); this.editorDecision.set(null); this.roomEditorError.set(message);
    this.focusRoomDetailsControl('.room-editor-footer button');
  }
  private syncEditedRoomPhotos(room: Room, session: number): Observable<unknown> {
    const active = () => session === this.editorSessionVersion && !this.dataDestroyRef.destroyed;
    const updatePhotos = (change: (urls: string[]) => string[]) => {
      this.editingRoom.update(current => current ? {...current,image_urls:change(current.image_urls ?? [])} : null);
      this.rooms.update(rooms => rooms.map(current => String(current.id) === String(room.id) ? {...current,image_urls:change(current.image_urls ?? [])} : current));
    };
    const photos = [...this.editRoomPhotos];
    this.roomPhotoUploadProgress.set({completed:0,total:photos.length});
    const requests: Observable<unknown>[] = [
      ...this.removedRoomPhotoUrls.map(fileUrl =>
        this.http.delete(this.api + '/images/room/' + room.id, {headers:this.headers(),body:{fileUrl}}).pipe(tap(() => {
          if (!active()) return;
          updatePhotos(urls => urls.filter(url => url !== fileUrl));
          this.removedRoomPhotoUrls = this.removedRoomPhotoUrls.filter(url => url !== fileUrl);
        })),
      ),
      ...photos.map(photo => {
        const formData = new FormData();
        formData.append('imageType','room');formData.append('roomId',String(room.id));
        formData.append('altText','Room ' + this.editRoomForm.roomNumber);formData.append('image',photo);
        return this.http.post<{file_url:string}>(this.api + '/images',formData,{headers:this.headers()}).pipe(timeout(60_000),tap(image => {
          if (!active()) return;
          if (image.file_url) updatePhotos(urls => [...urls,image.file_url]);
          const index=this.editRoomPhotos.indexOf(photo);
          if(index>=0){URL.revokeObjectURL(this.editRoomPhotoPreviews[index]);this.editRoomPhotos=this.editRoomPhotos.filter((_,i)=>i!==index);this.editRoomPhotoPreviews=this.editRoomPhotoPreviews.filter((_,i)=>i!==index);}
          this.roomPhotoUploadProgress.update(progress=>({...progress,completed:progress.completed+1}));
        }));
      }),
    ];
    return from(requests).pipe(concatMap(request => request), toArray());
  }

  closeRoomSuccess(): void {
    if (this.roomSuccessTimer) clearTimeout(this.roomSuccessTimer);
    this.roomSuccessMessage.set('');
  }

  private showRoomSuccess(message: string): void {
    if (this.roomSuccessTimer) clearTimeout(this.roomSuccessTimer);
    this.roomSuccessMessage.set(message);
    this.roomSuccessTimer = setTimeout(() => this.roomSuccessMessage.set(''), NOTIFICATION_DURATION_MS);
  }
  requestRoomDelete(room: Room): void {
    if (this.user.role !== 'owner' || this.deletingRoom()) return;
    this.roomDeleteTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.roomPendingDelete.set({...room}); this.roomDeleteCheck.set(null); this.roomDeleteError.set('');
    this.checkRoomDeletion(); this.focusRoomDetailsControl('.delete-room-close,.room-delete-blocked-close');
  }
  checkRoomDeletion(): void {
    const room=this.roomPendingDelete();
    if (!room || this.deletingRoom() || this.user.role !== 'owner') return;
    const version=++this.roomDeleteRequestVersion;
    this.roomDeleteCheck.set(null); this.roomDeleteError.set('');
    if (!this.token) { this.roomDeleteError.set('Please sign in again to check this room.'); return; }
    this.checkingRoomDelete.set(true);
    this.http.get<{canDelete:boolean;occupants:number;linkedRecordCounts:Record<string,number>}>(
      `${this.api}/rooms/${room.id}/deletion-check`,{headers:this.headers()}
    ).pipe(timeout(15_000),takeUntilDestroyed(this.dataDestroyRef)).subscribe({
      next: check => {
        if (version!==this.roomDeleteRequestVersion) return;
        this.checkingRoomDelete.set(false); this.roomDeleteCheck.set(check);
        if(!check.canDelete)this.focusRoomDetailsControl('.room-delete-blocked-close');
      },
      error: () => { if (version!==this.roomDeleteRequestVersion) return; this.checkingRoomDelete.set(false); this.roomDeleteError.set('Could not check linked records. No room was changed. Please try again.'); },
    });
  }
  cancelRoomDelete(): void {
    if (this.deletingRoom()) return;
    this.roomDeleteRequestVersion++; this.roomPendingDelete.set(null); this.roomDeleteCheck.set(null); this.roomDeleteError.set(''); this.checkingRoomDelete.set(false);
    this.restoreRoomDeleteFocus();
  }
  private restoreRoomDeleteFocus(): void {
    if (this.ownerRoomDetailsTimer) clearTimeout(this.ownerRoomDetailsTimer);
    this.ownerRoomDetailsTimer=setTimeout(()=>{ if(this.roomDeleteTrigger?.isConnected) this.roomDeleteTrigger.focus(); },0);
  }
  confirmRoomDelete(): void {
    const room=this.roomPendingDelete(),check=this.roomDeleteCheck();
    if (!room || this.user.role!=='owner' || this.deletingRoom() || this.checkingRoomDelete() || !check?.canDelete || Number(check.occupants)!==0 || this.roomDeleteLinks().length) return;
    const version=++this.roomDeleteRequestVersion; this.ownerRoomDeleteVersion++; this.deletingRoom.set(true); this.roomDeleteError.set('');
    this.http.delete(`${this.api}/rooms/${room.id}`,{headers:this.headers()}).pipe(timeout(15_000),takeUntilDestroyed(this.dataDestroyRef)).subscribe({
      next: () => {
        if (version!==this.roomDeleteRequestVersion) return;
        this.ownerRoomDeleteVersion++; this.deletingRoom.set(false); this.roomPendingDelete.set(null); this.roomDeleteCheck.set(null);
        this.rooms.update(rooms=>rooms.filter(item=>String(item.id)!==String(room.id)));
        this.showRoomSuccess(`Room ${room.room_number} was deleted.`); this.restoreRoomDeleteFocus(); this.load();
      },
      error: error => {
        if (version!==this.roomDeleteRequestVersion) return;
        this.deletingRoom.set(false);
        if (error.status===409) {
          this.roomDeleteCheck.set({canDelete:false,occupants:Number(error.error?.occupants)||0,linkedRecordCounts:error.error?.linkedRecordCounts ?? {}});
          this.roomDeleteError.set('This room has occupants or linked records and cannot be deleted. Its history has been preserved.');
        } else {
          this.roomDeleteCheck.set(null);
          this.roomDeleteError.set('Could not confirm deletion. Check the room again before retrying.');
        }
        this.focusRoomDetailsControl('.room-delete-message');
      },
    });
  }
  @HostListener('document:keydown',['$event'])
  trapRoomDeleteFocus(event:KeyboardEvent): void {
    if (event.key!=='Tab' || !this.roomPendingDelete()) return;
    const modal=document.querySelector<HTMLElement>('.delete-room-confirmation');
    const buttons=[...(modal?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])],first=buttons[0],last=buttons.at(-1);
    if (!first) { event.preventDefault(); modal?.focus(); }
    else if (!buttons.includes(document.activeElement as HTMLButtonElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
    else if (event.shiftKey && document.activeElement===first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement===last) { event.preventDefault(); first.focus(); }
  }
  bookingApprovalIssue(booking:Booking):string { return capacityIssue([booking]); }
  bookingStatus(booking: Booking, status: string): void {
    if(status==='confirmed'){const issue=this.bookingApprovalIssue(booking);if(issue){this.showNotice(issue,true,'bookings');return;}}
    if(this.user.role!=='owner'||booking.status!=='pending'||!['confirmed','rejected'].includes(status)||this.savingRequestReview()||this.bookingRecordBusy())return;
    this.bookingSchedule.reset(status === 'confirmed' ? [booking] : []);
    this.requestDeclineReason.set('');this.requestReviewError.set('');this.requestReview.set({kind:'booking',ids:[Number(booking.id)],status:status as 'confirmed'|'rejected',records:[(booking.tenant_name||'Tenant')+' · '+booking.booking_reference+' · '+(booking.boarding_house_name||'Property')+' · '+(/^(room|bedspace)\b/i.test(booking.room_number)?booking.room_number:'Room '+booking.room_number)]});
  }
  toggleUser(user: User): void {
    this.http
      .put(
        `${this.api}/users/${this.userReference(user)}`,
        { isActive: !user.is_active },
        { headers: this.headers() },
      )
      .subscribe({
        next: () => this.load(),
        error: (error) => this.fail(error.error?.message ?? 'Could not update user.'),
      });
  }
  ownerApplicationReviewed(user:User):void {this.users.update(rows=>rows.map(row=>Number(row.id)===Number(user.id)?{...row,...user}:row));this.selectedAccount.update(row=>row&&Number(row.id)===Number(user.id)?{...row,...user}:row);this.showNotice('Owner application review saved. The owner can view your feedback.',false,'users');}
  verifyOwner(user: User, status: 'approved' | 'rejected', event?: Event): void {
    event?.stopPropagation();
    if (event?.currentTarget instanceof HTMLElement) this.userActionTrigger = event.currentTarget;
    this.requestOwnerReview(status,[user]);
  }
  private headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${this.token}` });
  }
  private setData(key: string, data: unknown[]): void {
    if (key === 'rentReminders' && this.user.role === 'tenant') {
      const reminders = (data as RentReminder[]).map(record => ({ ...record,booking_id:Number(record.booking_id),payment_id:record.payment_id ? Number(record.payment_id) : null }));
      this.rentReminderError.set(''); this.rentReminders.update(previous => reconcileRecords(previous, reminders, record => record.id));
      this.notifyRentReminders(reminders);
    }
    if (key === 'maintenance' && ['owner','tenant'].includes(this.user.role)) {
      const records = reconcileRecords(this.maintenanceRequests(), (data as MaintenanceRequest[]).map(record => ({...record,id:Number(record.id)})), record => record.id);
      if (this.user.role === 'owner') if (this.user.role === 'owner') this.activity.observe('maintenance',records); this.maintenanceRequests.set(records);
      if (this.page() === 'maintenance') this.markSidebarSeen('maintenance');
    }
    if (key === 'bookings') {
      const bookings = reconcileRecords(this.bookings(), (data as Booking[]).map((booking) => ({ ...booking, id: Number(booking.id) })), record => record.id);
      this.activity.observe('booking', bookings);
      this.bookings.set(bookings);
      this.selectedBooking.update(record=>record?bookings.find(updated=>updated.id===record.id)??null:null);
      const eligible=new Set(bookings.filter(this.canSelectBooking).map(record=>record.id));this.selectedBookingIds.update(ids=>new Set([...ids].filter(id=>eligible.has(id))));
    }
    if (key === 'payments') {
      const payments = reconcileRecords(this.payments(), (data as Payment[]).map((payment) => ({ ...payment, id: Number(payment.id) })), record => record.id);
      if (this.user.role !== 'admin') this.activity.observe('payment', groupReceipts(payments));
      this.payments.set(payments);
    }
    if (key === 'visits') {
      const visits = reconcileRecords(this.visitRequests(), (data as VisitRequest[]).map((visit) => ({ ...visit, id: Number(visit.id), status: visit.status === 'pending' && this.cancelledVisitIds.has(Number(visit.id)) ? 'cancelled' : visit.status })).filter((visit) => !this.deletedVisitIds.has(visit.id)), record => record.id);
      if (this.user.role !== 'admin') this.activity.observe('visit', visits);
      this.visitRequests.set(visits);
      const available = new Set(visits.filter(visit => this.canSelectVisit(visit)).map((visit) => visit.id));
      this.selectedVisitIds.update((ids) => new Set([...ids].filter((id) => available.has(id))));
      this.selectedVisitRequest.update((selected) => selected ? visits.find((visit) => visit.id === selected.id) ?? null : null);
    }
    if(key===this.page() && ['bookings','visits','payments','maintenance'].includes(key))this.markSidebarSeen(key);
    if (key === 'leases') {
      const leases = reconcileRecords(this.leases(), (data as Lease[]).map(lease => ({ ...lease, id: Number(lease.id) })), record => record.id);
      if (this.user.role === 'tenant') this.activity.observe('lease', leases);
      this.leases.set(leases);
      if (this.user.role === 'tenant' && this.pendingTenantLeaseId !== null) {
        const requested = leases.find(item => item.id === this.pendingTenantLeaseId);
        this.pendingTenantLeaseId = null;
        if (requested) this.requestedTenantLease.set(requested);
        else this.showNotice('This lease is no longer available.', true, 'leases');
      }
      this.selectedLease.update(selected => selected ? leases.find(lease => lease.id === selected.id) ?? null : null);
      if (this.selectedLease()?.status !== 'active') this.confirmingLeaseEnd.set(false);
      if (this.selectedLease()?.status !== 'ended') this.confirmingLeaseArchive.set(false);
      if (this.selectedLease()?.status !== 'ended') this.confirmingLeaseReactivate.set(false);
    }
    if (key === 'properties') {
      if (this.user.role === 'admin') this.activity.observe('property', data as Property[]);
      this.properties.update(previous => reconcileRecords(previous, data as Property[], record => record.id));
      if (this.selectedProperty()) { const latest = this.properties().find(property => String(property.id) === String(this.selectedProperty()!.id)); if (latest) { this.selectedProperty.set(latest); if (this.propertyPhotoIndex() >= this.propertyImageUrls(latest).length) this.propertyPhotoIndex.set(0); } else this.closeDetails(); }
    }
    if (key === 'rooms') {
      const rooms = reconcileRecords(this.rooms(), data as Room[], record => record.id);
      this.rooms.set(rooms);
      const selected = this.selectedRoom();
      if (selected) {
        const updated = rooms.find((room) => String(room.id) === String(selected.id));
        if (updated) {
          this.selectedRoom.set(updated);
          this.roomPhotoIndex.set(Math.min(this.roomPhotoIndex(), Math.max(this.roomImageUrls(updated).length - 1, 0)));
        } else this.closeDetails();
      }
    }
    if (key === 'users') {
      if (this.user.role === 'admin') this.activity.observe('user', (data as User[]).filter(account => String(account.id) !== String(this.user.id)));
      this.restoreUserNotifications();
      this.users.update(previous => reconcileRecords(previous, data as User[], record => record.id));
      const selected = this.selectedAccount();
      if (selected) { const latest = this.users().find(account => String(account.id) === String(selected.id)); if (latest) this.selectedAccount.set({...selected,...latest}); else this.closeAccountDetails(); }
      this.hasUserDirectorySnapshot = true;
      if (this.seenUserIds() === null || (this.markUsersSeenOnLoad && this.page() === 'users')) this.markUsersAsSeen();
      this.markUsersSeenOnLoad = false;
      const available = new Set(this.selectableUsers().map(account => Number(account.id)));
      this.selectedUserIds.update(ids => ids.filter(id => available.has(id)));
    }
  }

  private notifyRentReminders(reminders: RentReminder[]): void {
    for (const reminder of reminders) {
      if (!reminder.can_pay || this.seenRentReminderKeys.has(reminder.reminder_key)) continue;
      this.seenRentReminderKeys.add(reminder.reminder_key);
      this.activity.add(reminder.message,{ type:'rent_due',recordId:reminder.booking_id,rentMonth:reminder.rent_month },'payments');
    }
  }
  showNotice(message: string, addToNotifications = true, tab = this.page()): void {
    this.closeNotice();
    this.notice.set(message);
    // Owner bells contain incoming tenant events, not local action confirmations or errors.
    if (addToNotifications && this.user.role === 'admin') this.activity.add(message, undefined, tab);
    this.noticeTimer = setTimeout(() => this.notice.set(''), NOTIFICATION_DURATION_MS);
  }

  closeNotice(): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.notice.set('');
  }

  private fail(message: string): void {
    this.loading.set(false);
    this.showNotice(message);
  }
}
