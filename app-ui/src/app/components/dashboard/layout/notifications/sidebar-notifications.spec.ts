import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';

describe('Visit-to-clear sidebar badges and matching bulk controls',()=>{
  const route=new BehaviorSubject(convertToParamMap({})),navigate=vi.fn();
  const booking={id:1,booking_reference:'BK-1',room_number:'101',boarding_house_name:'Main',move_in_date:'2026-10-24',monthly_rate:1500,status:'pending'};
  const visit={id:1,room_number:'101',boarding_house_name:'Main',status:'pending',created_at:'2026-10-24'};
  beforeEach(async()=>{
    vi.useFakeTimers();route.next(convertToParamMap({}));localStorage.removeItem('bhms:owner:903:sidebar-seen-v1');
    localStorage.removeItem('bhms:owner:903:activity-v1');
    TestBed.configureTestingModule({imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate}},{provide:ActivatedRoute,useValue:{queryParamMap:route}},{provide:MessagingService,useValue:{unreadCount:signal(3),conversations:signal([]),loading: signal(false), inboxError: signal(''),markRead:vi.fn(),refresh:vi.fn()}}]});
    await TestBed.compileComponents();
  });
  afterEach(()=>{TestBed.inject(HttpTestingController).verify();vi.useRealTimers();});
  const create=()=>{const fixture=TestBed.createComponent(DashboardComponent);fixture.componentRef.setInput('user',{id:903,role:'owner',full_name:'Owner',email:'owner@example.com'});fixture.detectChanges();return {fixture,dashboard:fixture.componentInstance};};
  it('clears visited tabs immediately and does not restore old counts after polling',()=>{
    const {fixture,dashboard}=create();dashboard['setData']('bookings',[booking]);dashboard['setData']('visits',[visit]);expect(dashboard.sidebarCount('bookings')).toBe(1);expect(dashboard.sidebarCount('visits')).toBe(1);
    dashboard.go('bookings');expect(dashboard.sidebarCount('bookings')).toBe(0);expect(dashboard.sidebarCount('visits')).toBe(1);
    route.next(convertToParamMap({tab:'bookings'}));dashboard['setData']('bookings',[booking,{...booking,id:2}]);fixture.detectChanges();expect(dashboard.sidebarCount('bookings')).toBe(0);
    route.next(convertToParamMap({}));dashboard['setData']('bookings',[booking,{...booking,id:2},{...booking,id:3}]);expect(dashboard.sidebarCount('bookings')).toBe(1);expect(dashboard.bookings().every(record=>record.status==='pending')).toBe(true);fixture.destroy();
  });
  it('clears deep-linked tabs when their data arrives after navigation',()=>{route.next(convertToParamMap({tab:'visits'}));const {fixture,dashboard}=create();dashboard['setData']('visits',[visit]);expect(dashboard.sidebarCount('visits')).toBe(0);route.next(convertToParamMap({}));dashboard['setData']('visits',[visit]);expect(dashboard.sidebarCount('visits')).toBe(0);dashboard['setData']('visits',[visit,{...visit,id:2}]);expect(dashboard.sidebarCount('visits')).toBe(1);fixture.destroy();});
  it('acknowledges the messages tab without sending read receipts for conversations',()=>{
    const {fixture,dashboard}=create(),messaging=TestBed.inject(MessagingService);const chat={id:1,contact_id:2,contact_name:'Maria Santos',contact_role:'tenant',unread_count:3,last_message_at:'2026-10-24T12:00:00Z',last_message:'Hello'};
    messaging.conversations.set([chat as never]);fixture.detectChanges();expect(dashboard.sidebarCount('messages')).toBe(3);route.next(convertToParamMap({tab:'messages'}));fixture.detectChanges();expect(dashboard.sidebarCount('messages')).toBe(0);route.next(convertToParamMap({}));fixture.detectChanges();expect(dashboard.sidebarCount('messages')).toBe(0);
    messaging.conversations.set([{...chat,unread_count:4,last_message_at:'2026-10-24T12:01:00Z'} as never]);fixture.detectChanges();expect(dashboard.sidebarCount('messages')).toBe(1);expect(messaging.markRead).not.toHaveBeenCalled();expect(messaging.unreadCount()).toBe(3);fixture.destroy();
  });
  it('uses the shared booking button styles and eligible counts without a clear-selection button',()=>{
    route.next(convertToParamMap({tab:'visits'}));const {fixture,dashboard}=create();dashboard['setData']('visits',[visit,{...visit,id:2,status:'approved'},{...visit,id:3,status:'declined'}]);dashboard.toggleAllVisitSelections();fixture.detectChanges();const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.visit-bulk-approve')?.classList.contains('booking-bulk-button')).toBe(true);expect(root.querySelector('.visit-bulk-approve')?.textContent).toContain('Approve selected (1)');expect(root.querySelector('.visit-bulk-delete')?.classList.contains('danger')).toBe(true);expect(root.querySelector('.visit-bulk-delete')?.textContent).toContain('Delete selected (1)');expect(root.querySelector('.visit-bulk-clear')).toBeNull();expect(root.querySelectorAll('.visit-bulk-actions button')).toHaveLength(2);dashboard.toggleAllVisitSelections();expect(dashboard.selectedVisitIds().size).toBe(0);fixture.destroy();
  });
  it('starts owner visit filters with search and only renders top actions while records are checked',()=>{
    route.next(convertToParamMap({tab:'visits'}));const {fixture,dashboard}=create();dashboard['setData']('visits',[visit]);fixture.detectChanges();const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.owner-visits-card .visit-record-heading .filter-search-button')).not.toBeNull();expect(root.querySelector('.owner-visits-card .filter-panel input[type="search"]')).toBeNull();expect(root.querySelector('.visit-bulk-actions')).toBeNull();expect(root.querySelector('.visit-record-heading h3')?.textContent).toBe('Visit requests');
    root.querySelector<HTMLInputElement>('.visit-requests-table tbody input[type="checkbox"]')!.click();fixture.detectChanges();const controls=root.querySelector('.visit-record-controls')!;expect(controls.firstElementChild?.classList.contains('visit-record-heading')).toBe(true);expect(root.querySelector('.visit-record-heading .visit-bulk-approve')?.textContent).toContain('(1)');root.querySelector<HTMLInputElement>('.visit-requests-table tbody input[type="checkbox"]')!.click();fixture.detectChanges();expect(root.querySelector('.visit-bulk-actions')).toBeNull();expect(root.querySelector('.visit-record-heading h3')?.textContent).toBe('Visit requests');fixture.destroy();
  });
});
