import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { HomeComponent } from './home.component';

describe('Homepage automatic room fetching',()=>{
  let fixture:ComponentFixture<HomeComponent>,http:HttpTestingController;
  const property={id:1,name:'Garden House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan'};
  const room={id:1,boarding_house_id:1,room_number:'101',room_type:'bedspace',monthly_rate:1500,capacity:2,available_slots:1,status:'available',image_urls:[]};
  const api='http://localhost:5000/api';
  beforeEach(()=>{
    vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
    localStorage.removeItem('bhms_rooms_cache');localStorage.removeItem('bhms_properties_cache');
    TestBed.configureTestingModule({imports:[HomeComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigateByUrl:vi.fn()}}]});
    fixture=TestBed.createComponent(HomeComponent);http=TestBed.inject(HttpTestingController);
    http.expectOne(api+'/boarding-houses').flush([property]);http.expectOne(request => request.url === api+'/rooms').flush([room]);fixture.detectChanges();
  });
  afterEach(()=>{fixture.destroy();http.verify();vi.restoreAllMocks();vi.useRealTimers();localStorage.removeItem('bhms_rooms_cache');localStorage.removeItem('bhms_properties_cache');});
  function complete(){http.expectOne(api+'/boarding-houses').flush([property]);http.expectOne(request => request.url === api+'/rooms').flush([room]);}
  it('updates availability and rates automatically without resetting filters or the page',()=>{
    fixture.componentInstance.category='bedspace';fixture.componentInstance.area='Estancia';
    vi.advanceTimersByTime(5000);
    http.expectOne(api+'/boarding-houses').flush([property]);
    const latest = http.expectOne(request => request.url === api+'/rooms');
    expect(latest.request.params.get('limit')).toBe('8');
    expect(latest.request.params.get('availability')).toBe('open');
    expect(latest.request.params.get('roomType')).toBe('bedspace');
    expect(latest.request.params.get('barangay')).toBe('Estancia');
    latest.flush([{...room,available_slots:0,monthly_rate:2000},{...room,id:2,room_number:'102'}]);
    fixture.detectChanges();
    const cards=fixture.nativeElement.querySelectorAll('.home-room-card');expect(cards).toHaveLength(1);expect(cards[0].textContent).toContain('Room 102');
    expect(fixture.componentInstance.category).toBe('bedspace');expect(fixture.componentInstance.area).toBe('Estancia');expect(fixture.componentInstance.rooms[0].monthly_rate).toBe(2000);
  });
  it('keeps visible cards during refresh and prevents overlapping requests',()=>{
    vi.advanceTimersByTime(5000);const requests=http.match(()=>true);expect(requests).toHaveLength(2);
    vi.advanceTimersByTime(5000);http.expectNone(()=>true);expect(fixture.nativeElement.querySelectorAll('.home-room-card')).toHaveLength(1);
    requests.forEach(request=>request.flush(request.request.url.endsWith('/rooms')?[room]:[property]));
    vi.advanceTimersByTime(5000);complete();
  });
  it('refreshes on return and reconnection and stops after leaving the page',()=>{
    vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');vi.advanceTimersByTime(5000);http.expectNone(()=>true);
    vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');document.dispatchEvent(new Event('visibilitychange'));complete();
    window.dispatchEvent(new Event('online'));window.dispatchEvent(new Event('focus'));complete();
    fixture.destroy();vi.advanceTimersByTime(10000);window.dispatchEvent(new Event('online'));http.expectNone(()=>true);
  });
  it('recovers from stalled requests on a later automatic refresh',()=>{
    vi.advanceTimersByTime(5000);const stalled=http.match(()=>true);expect(stalled).toHaveLength(2);
    vi.advanceTimersByTime(20000);expect(stalled.every(request=>request.cancelled)).toBe(true);complete();
    vi.advanceTimersByTime(5000);complete();
  });
});
