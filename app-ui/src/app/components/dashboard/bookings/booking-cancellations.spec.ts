import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';
import { canSelectBooking } from './booking-lifecycle';

describe('Lease-only owner lifecycle restrictions',()=>{
  let dashboard:DashboardComponent,http:HttpTestingController;
  const booking={id:1,booking_reference:'BK-1',room_number:'101',boarding_house_name:'Sunset House',move_in_date:'2026-10-01',monthly_rate:1500,status:'confirmed'};
  const lease={id:11,booking_id:1,room_number:'101',boarding_house_name:'Sunset House',start_date:'2026-10-01',monthly_rate:1500,status:'active'};
  beforeEach(()=>{vi.useFakeTimers();TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:7,role:'owner',full_name:'Owner',email:'owner@example.com'};dashboard.token='owner-token';dashboard.bookings.set([booking]);dashboard.leases.set([lease]);http=TestBed.inject(HttpTestingController);});
  afterEach(()=>{dashboard.ngOnDestroy();http.verify();vi.useRealTimers();});
  it('excludes confirmed, checked-in and completed bookings from bulk actions',()=>{
    for(const status of ['confirmed','checked_in','completed']) {
      expect(canSelectBooking({status})).toBe(false);
      dashboard.requestBookingRemoval({...booking,status});
      expect(dashboard.bookingRemoval()).toBeNull();
    }
    expect(http.match(()=>true)).toHaveLength(0);
    expect(dashboard.leases()[0].status).toBe('active');
  });
  it('selects only pending requests and deletable history from a mixed list',()=>{
    dashboard.bookings.set(['confirmed','checked_in','pending','cancelled','rejected','completed'].map((status,i)=>({...booking,id:i+1,status})));
    dashboard.toggleAllBookingSelections();
    expect([...dashboard.selectedBookingIds()]).toEqual([3,4,5]);
    dashboard.toggleAllBookingSelections();
    expect(dashboard.selectedBookingIds().size).toBe(0);
    expect(http.match(()=>true)).toHaveLength(0);
  });
  it('counts actionable requests independently of filters and excludes provider/paid/owner payments',()=>{
    dashboard.bookings.set([booking,{...booking,id:2,status:'pending'}]);dashboard.bookingStatusFilter='confirmed';
    dashboard.visitRequests.set([{id:1,room_number:'101',boarding_house_name:'Main',status:'pending',created_at:'2026-10-01'}]);
    const payment={id:1,amount:1500,payment_for:'rent',payment_status:'pending',created_at:'2026-10-01',submitted_by_role:'tenant' as const};
    dashboard.payments.set([payment,{...payment,id:2,payment_status:'paid'},{...payment,id:3,payment_provider:'paymongo'},{...payment,id:4,submitted_by_role:'owner'}]);
    TestBed.inject(MessagingService).conversations.set([{id:1,unread_count:3} as never]);
    // The test service has a separate unread signal, matching the production service API.
    (TestBed.inject(MessagingService).unreadCount as unknown as {set(value:number):void}).set(3);
    expect(['bookings','visits','payments','messages'].map(tab=>dashboard.sidebarCount(tab))).toEqual([1,1,1,3]);
    dashboard.user={...dashboard.user,role:'tenant'};expect(dashboard.sidebarCount('bookings')).toBe(0);expect(dashboard.sidebarCount('messages')).toBe(3);
  });
  it('select-all respects filters, supports deselection and ignores completed records',()=>{dashboard.bookingDateFilter='all';dashboard.bookings.set([booking,{...booking,id:2,status:'rejected'},{...booking,id:3,status:'cancelled'},{...booking,id:4,status:'completed'}]);dashboard.bookingStatusFilter='rejected';dashboard.toggleAllBookingSelections();expect([...dashboard.selectedBookingIds()]).toEqual([2]);dashboard.toggleAllBookingSelections();expect(dashboard.selectedBookingIds().size).toBe(0);dashboard.bookingStatusFilter='all';dashboard.toggleAllBookingSelections();expect([...dashboard.selectedBookingIds()]).toEqual([2,3]);});
});
