import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import type { User } from '../../../../models';
import type { Booking } from '../../bookings/booking';

@Component({
  selector: 'app-tenant-overview',
  imports: [DatePipe, TitleCasePipe],
  templateUrl: './tenant-overview.component.html',
  styleUrl: './tenant-overview.component.css',
})
export class TenantOverviewComponent {
  readonly role = input<User['role']>('tenant');
  readonly bookings = input<readonly Booking[]>([]);
  readonly paymentCount = input(0);
  readonly refreshRequested = output<void>();
  readonly navigateRequested = output<'bookings'>();
  readonly activeBookingCount = computed(() => this.bookings().filter(booking => ['confirmed','checked_in'].includes(booking.status)).length);
}
