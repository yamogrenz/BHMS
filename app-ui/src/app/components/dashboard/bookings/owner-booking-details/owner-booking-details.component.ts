import { ManagerActivityComponent } from '../../../shared/manager-activity.component';
import { requiredDeposit } from '../../../shared/upfront-costs/deposit-rule';
import { BookingRentSummaryComponent } from '../booking-rent-schedule.component';
import {BookingGuidanceComponent} from '../booking-guidance.component';
import {bookingStatusLabel, nextBookingAction} from '../booking-guidance';
import {RoomPricePipe} from '../../../../services/room-price.pipe';
import { bookingApprovalIssue } from '../booking-capacity';
import {ReservationPaymentComponent} from '../../../shared/reservation-payment/reservation-payment.component';
import { UpfrontCostsComponent } from "../../../shared/upfront-costs/upfront-costs.component";
import { ProfileAvatarComponent } from '../../../shared/profile-avatar/profile-avatar.component';
import { CurrencyPipe, DatePipe, TitleCasePipe } from '@angular/common';
import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output } from '@angular/core';
import type { TenantBookingRecord } from '../tenant-bookings/tenant-bookings.component';
import { canDeleteBooking } from '../booking-lifecycle';
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';

export interface OwnerBookingDetails extends TenantBookingRecord {
  manager_activity?: import('../../../shared/manager-activity.component').ManagerActivity[] | null;
  tenant_id?: number;
  tenant_name?: string;
  tenant_email?: string;
  tenant_phone?: string;
}

@Component({
  selector: 'app-owner-booking-details',
  imports:[BookingRentSummaryComponent,ManagerActivityComponent, BookingGuidanceComponent,RoomPricePipe,ReservationPaymentComponent,UpfrontCostsComponent,ProfileAvatarComponent,CurrencyPipe, DatePipe, TitleCasePipe, RoomPhotosComponent],
  templateUrl: './owner-booking-details.component.html',
  styleUrls: ['./owner-booking-details.component.css','./owner-booking-refresh.css','../../shared/detail-header-actions.css'],
})
export class OwnerBookingDetailsComponent {
  readonly bookingStatusLabel=bookingStatusLabel; readonly nextBookingAction=nextBookingAction;
  readonly booking = input.required<OwnerBookingDetails>();
  readonly canManage = input(false);
  readonly approvalIssue = computed(()=>bookingApprovalIssue([this.booking()]));
  readonly inactive = input(false);
  readonly closed = output<void>();readonly changed=output<void>();
  readonly messageRequested = output<number>();
  readonly statusRequested = output<'confirmed' | 'rejected'>();
  readonly deleteRequested = output<void>();
  readonly canDeleteFromDetails = computed(() => canDeleteBooking(this.booking()));
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.owner-booking-close')?.focus());
    let wasInactive = false;
    effect(() => {
      const inactive = this.inactive();
      if (wasInactive && !inactive) afterNextRender(() => (this.host.nativeElement.querySelector<HTMLElement>('.owner-booking-delete') || this.host.nativeElement.querySelector<HTMLElement>('.owner-booking-close'))?.focus(), { injector:this.injector });
      wasInactive = inactive;
    });
  }
  readonly deposit = computed(() => requiredDeposit(this.booking()));
  roomName(): string {
    const number = this.booking().room_number;
    return /^(room|bedspace)\b/i.test(number) ? number : `Room ${number || 'not recorded'}`;
  }
  close(): void { if (!this.inactive()) this.closed.emit(); }
  message(): void { if (this.canManage() && this.booking().tenant_id && !this.inactive()) this.messageRequested.emit(Number(this.booking().tenant_id)); }
  review(status: 'confirmed' | 'rejected'): void { if (this.canManage() && this.booking().status === 'pending' && !this.inactive() && (status === 'rejected' || !this.approvalIssue())) this.statusRequested.emit(status); }
  remove(): void { if (this.canManage() && this.canDeleteFromDetails() && !this.inactive()) this.deleteRequested.emit(); }
  onKey(event: KeyboardEvent): void {
    if (this.inactive()) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.close(); return; }
    if (event.key !== 'Tab') return;
    const modal = event.currentTarget as HTMLElement;
    const controls = [...modal.querySelectorAll<HTMLElement>(':is(button,input,select,textarea,summary,a[href]):not(:disabled)')];
    const visibleControls=controls.filter(control=>{const details=control.closest('details:not([open])');return !details || control===details.querySelector('summary');});
    const first = visibleControls[0], last = visibleControls.at(-1);
    if (!first || !last) return;
    if (!modal.contains(document.activeElement) || (!event.shiftKey && document.activeElement === last)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  }
}
