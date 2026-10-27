import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Desktop booking actions', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.stubGlobal('innerWidth',1440); vi.stubGlobal('innerHeight',900);
    TestBed.configureTestingModule({ imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),
      {provide:Router,useValue:{navigate:vi.fn()}}, {provide:ActivatedRoute,useValue:{queryParamMap:of(convertToParamMap({tab:'bookings'}))}},
      {provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),inboxError:signal('')}},
    ] });
  });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  beforeEach(async () => { await TestBed.compileComponents(); });
  const create = (top=400,right=1400) => {
    const fixture=TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user',{id:1,role:'owner',full_name:'Owner',email:'owner@example.com'});
    const dashboard=fixture.componentInstance; dashboard.bookingDateFilter='all';
    dashboard.bookings.set([{id:1,booking_reference:'BK-101',tenant_name:'Maria Santos',tenant_email:'maria@example.com',room_number:'101',boarding_house_name:'Main',move_in_date:'2026-10-14',monthly_rate:1500,status:'pending'}]); fixture.detectChanges();
    const root=fixture.nativeElement as HTMLElement, button=root.querySelector<HTMLButtonElement>('.owner-bookings-table .booking-menu-toggle')!;
    const rect={top,bottom:top+32,left:right-30,right,width:30,height:32,x:right-30,y:top,toJSON:()=>({})} as DOMRect;
    vi.spyOn(button,'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(button,'getClientRects').mockReturnValue([rect] as unknown as DOMRectList);
    return {fixture,dashboard,root,button};
  };
  it('anchors a desktop menu below its trigger, outside the scrolling table clipping area', () => {
    const {fixture,dashboard,root,button}=create(); button.click(); fixture.detectChanges();
    expect(dashboard.desktopBookingMenuPosition()).toEqual({left:1224,top:438});
    expect(root.querySelector('.desktop-booking-menu')?.getAttribute('id')).toBe('booking-table-menu-1');
    expect(root.querySelectorAll('.desktop-booking-menu button')).toHaveLength(1); expect(root.querySelector('.desktop-booking-menu')?.textContent).not.toContain('Cancel request'); expect(dashboard.selectedBooking()).toBeNull(); fixture.destroy();
  });
  it('opens upwards near the viewport bottom and clamps the left edge', () => {
    const {fixture,dashboard,button}=create(850,100); button.click(); fixture.detectChanges();
    expect(dashboard.desktopBookingMenuPosition()).toEqual({left:8,top:758}); fixture.destroy();
  });
  it('closes on table scroll or resize and restores its own trigger on Escape', () => {
    const {fixture,dashboard,root,button}=create(); button.click(); fixture.detectChanges();
    dashboard.onNavigationEscape(); fixture.detectChanges(); expect(dashboard.bookingMenuId()).toBeNull(); expect(document.activeElement).toBe(button);
    button.click(); fixture.detectChanges(); root.querySelector('.owner-bookings-table')!.dispatchEvent(new Event('scroll')); fixture.detectChanges(); expect(dashboard.bookingMenuId()).toBeNull();
    button.click(); fixture.detectChanges(); dashboard.onViewportResize(); fixture.detectChanges(); expect(dashboard.bookingMenuId()).toBeNull(); fixture.destroy();
  });
  it('leaves the existing mobile menu toggle behavior unchanged', () => {
    const {fixture,dashboard}=create(); dashboard.toggleBookingMenu(1); fixture.detectChanges();
    expect(dashboard.bookingMenuId()).toBe(1); expect(dashboard.desktopBookingMenuPosition()).toBeNull();
    dashboard.closeDesktopBookingMenu(); expect(dashboard.bookingMenuId()).toBe(1);
    dashboard.toggleBookingMenu(1); expect(dashboard.bookingMenuId()).toBeNull(); fixture.destroy();
  });
});
