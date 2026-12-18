import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner booking actions', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.stubGlobal('innerWidth',1440); vi.stubGlobal('innerHeight',900);
    TestBed.configureTestingModule({ imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),
      {provide:Router,useValue:{navigate:vi.fn()}}, {provide:ActivatedRoute,useValue:{queryParamMap:of(convertToParamMap({tab:'bookings'}))}},
      {provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}},
    ] });
  });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  beforeEach(async () => { await TestBed.compileComponents(); });
  const create = () => {
    const fixture=TestBed.createComponent(DashboardComponent);fixture.componentRef.setInput('user',{id:1,role:'owner',full_name:'Owner',email:'owner@example.com'});
    const dashboard=fixture.componentInstance;dashboard.bookingDateFilter='all';
    const booking={id:1,booking_reference:'BK-101',tenant_name:'Maria Santos',tenant_email:'maria@example.com',room_number:'101',boarding_house_name:'Main',move_in_date:'2026-10-14',monthly_rate:1500,status:'rejected'};
    dashboard.bookings.set([booking]);fixture.detectChanges();return {fixture,dashboard,booking,root:fixture.nativeElement as HTMLElement};
  };
  it('previews the first rent date and submits only a valid custom date for approval', () => {
    const {fixture,dashboard,booking}=create();
    const pending={...booking,status:'pending',move_in_date:'2028-01-31',move_out_date:'2028-04-01'};
    dashboard.token='test-owner';
    dashboard.bookings.set([pending]);
    dashboard.bookingStatus(pending,'confirmed');
    const draft=dashboard.bookingSchedule;
    expect(draft.first()).toEqual(['2028-01-31']);
    draft.timing.set('after_first_month');
    expect(draft.first()).toEqual(['2028-02-29']);
    draft.timing.set('custom');
    const http=TestBed.inject(HttpTestingController);
    for (const date of ['', '2028-01-30', '2028-04-01']) {
      draft.customDate.set(date);
      dashboard.confirmRequestReview();
      http.expectNone(req=>req.method==='PUT');
    }
    draft.customDate.set('2028-02-05');
    dashboard.confirmRequestReview();
    const review=http.expectOne(req=>req.method==='PUT' && req.url.endsWith('/bookings/1'));
    expect(review.request.body).toEqual({status:'confirmed',rentDueTiming:'custom',rentDueDate:'2028-02-05'});
    review.flush({message:'Availability changed'},{status:409,statusText:'Conflict'});
    expect(dashboard.requestReviewError()).toBe('Availability changed');
    expect(draft.customDate()).toBe('2028-02-05');
    dashboard.cancelRequestReview();
    dashboard.bookingStatus({...pending,stay_type:'transient'},'confirmed');
    expect(draft.enabled()).toBe(false);
    expect(draft.payload()).toEqual({});
    fixture.destroy();
  });
  it('shows Delete directly in Actions and asks for confirmation without opening record details',()=>{
    const {fixture,dashboard,root}=create();const button=root.querySelector<HTMLButtonElement>('.owner-bookings-table .booking-row-delete')!;
    expect(button.textContent?.trim()).toBe('Delete');expect(button.getAttribute('aria-label')).toBe('Delete booking BK-101');expect(root.querySelector('.owner-bookings-table .booking-menu-toggle')).toBeNull();
    button.click();fixture.detectChanges();expect(dashboard.bookingRemoval()?.id).toBe(1);expect(dashboard.selectedBooking()).toBeNull();expect(TestBed.inject(HttpTestingController).match(req=>req.method==='POST'||req.method==='DELETE')).toHaveLength(0);fixture.destroy();
  });
  it('shows inline deletion only for declined and cancelled records without a reservation fee',()=>{
    const {fixture,dashboard,booking,root}=create();
    for(const status of ['pending','confirmed','checked_in','completed','rejected','cancelled']){
      dashboard.bookings.set([{...booking,status}]);fixture.detectChanges();expect(!!root.querySelector('.owner-bookings-table .booking-row-delete')).toBe(['rejected','cancelled'].includes(status));
    }
    dashboard.bookings.set([{...booking,reservation_fee_cents:50000}]);fixture.detectChanges();expect(root.querySelector('.booking-row-delete')).toBeNull();fixture.destroy();
  });
  it('also exposes the direct Delete action on mobile cards',()=>{
    const {fixture,root}=create();expect(root.querySelector('.booking-mobile-card .booking-row-delete')?.textContent?.trim()).toBe('Delete');expect(root.querySelector('.booking-mobile-card .booking-menu-toggle')).toBeNull();fixture.destroy();
  });

  it('shows mobile approval and decline directly and keeps their clicks out of record details',()=>{
    const {fixture,dashboard,booking,root}=create();
    dashboard.bookings.set([{...booking,status:'pending',available_slots:2}]);fixture.detectChanges();
    const action=vi.spyOn(dashboard,'bookingStatus').mockImplementation(()=>{});
    const approve=root.querySelector<HTMLButtonElement>('.booking-mobile-card .booking-confirm-action')!;
    const decline=root.querySelector<HTMLButtonElement>('.booking-mobile-card .booking-decline-action')!;
    expect(root.querySelector('.booking-mobile-card .booking-menu-toggle')).toBeNull();
    expect(approve.textContent?.trim()).toBe('Approve');expect(decline.textContent?.trim()).toBe('Decline');
    approve.click();expect(action).toHaveBeenLastCalledWith(expect.objectContaining({id:1}),'confirmed');
    decline.click();expect(action).toHaveBeenLastCalledWith(expect.objectContaining({id:1}),'rejected');
    expect(dashboard.selectedBooking()).toBeNull();
    dashboard.bookings.set([{...booking,status:'pending',available_slots:0}]);fixture.detectChanges();
    expect(approve.disabled).toBe(true);expect(decline.disabled).toBe(false);
    fixture.destroy();
  });
});
