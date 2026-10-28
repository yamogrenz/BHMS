import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { HomeComponent } from './home.component';
import { AuthSessionService } from '../../services/auth-session.service';

describe('Homepage room preview', () => {
  let fixture: ComponentFixture<HomeComponent>, http: HttpTestingController;
  const navigate = vi.fn();
  const authenticated = signal(false);
  const user = signal<{role: string} | null>(null);
  const property = { id:1, name:'Garden House', address_line:'Main Street', barangay:'Estancia', municipality:'Kalibo', province:'Aklan' };
  const rooms = Array.from({length:12}, (_, index) => ({ id:index+1, boarding_house_id:index===11?2:1, room_number:index===0?'room 101':String(101+index), room_type:index===10?'studio':'bedspace', monthly_rate:1500, capacity:5, available_slots:4, is_furnished:true, status:'available', boarding_house_name:'Garden House', image_urls:['data:image/png;base64,preview'] }));
  const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(() => {
    if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype,'showModal',originalShowModal); else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if (originalClose) Object.defineProperty(HTMLDialogElement.prototype,'close',originalClose); else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  beforeEach(() => {
    localStorage.removeItem('bhms_rooms_cache'); localStorage.removeItem('bhms_properties_cache');
    navigate.mockReset(); authenticated.set(false); user.set(null);
    TestBed.configureTestingModule({ imports:[HomeComponent], providers:[provideHttpClient(), provideHttpClientTesting(), {provide:Router, useValue:{navigateByUrl:navigate}}, {provide:AuthSessionService,useValue:{isAuthenticated:authenticated,user}}] });
    fixture=TestBed.createComponent(HomeComponent); http=TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:5000/api/boarding-houses').flush([property,{...property,id:2,barangay:'Tigayon'}]);
  });
  afterEach(() => { fixture.destroy(); http.verify(); vi.restoreAllMocks(); localStorage.removeItem('bhms_rooms_cache'); localStorage.removeItem('bhms_properties_cache'); });
  const root=()=>fixture.nativeElement as HTMLElement;
  function load() { http.expectOne('http://localhost:5000/api/rooms').flush(rooms); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges(); }

  it('renders at most eight rooms and keeps the full matching count', () => {
    load();
    expect(root().querySelectorAll('.home-room-card')).toHaveLength(8);
    expect(root().querySelector('.room-preview-count')?.textContent).toContain('Showing 8 of 12 rooms');
    expect(root().querySelector('.home-room-card h3')?.textContent).toContain('room 101');
    expect(root().querySelector('.home-room-card h3')?.textContent).not.toContain('Room room');
  });
  it('opens the selected detail photo larger and returns to details on Escape', async () => {
    load(); const home=fixture.componentInstance;
    const room={...home.rooms[0],image_urls:['https://example.com/room-one.jpg','https://example.com/room-two.jpg']};
    home.openRoomDetails(room); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    root().querySelector<HTMLButtonElement>('.public-gallery-arrow.right')!.click(); fixture.detectChanges();
    const trigger=root().querySelector<HTMLButtonElement>('.public-photo-open')!;
    trigger.focus(); trigger.click(); await fixture.whenStable();
    const viewer=root().querySelector<HTMLDialogElement>('.room-photo-viewer')!;
    expect(viewer.open).toBe(true);
    expect(viewer.querySelector<HTMLImageElement>('.photo-viewer-stage img')!.src).toBe('https://example.com/room-two.jpg');
    viewer.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})); await fixture.whenStable();
    expect(viewer.querySelector<HTMLImageElement>('.photo-viewer-stage img')!.src).toBe('https://example.com/room-one.jpg');
    viewer.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await fixture.whenStable();
    expect(root().querySelector('.room-photo-viewer')).toBeNull();
    expect(root().querySelector<HTMLDialogElement>('.public-room-modal')!.open).toBe(true);
    expect(home.selectedRoom?.id).toBe(room.id); expect(home.roomPhotoIndex).toBe(1);
    expect(document.activeElement).toBe(trigger);
  });
  it('filters the whole inventory before limiting the preview', () => {
    load(); fixture.componentInstance.category='studio'; fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(root().querySelectorAll('.home-room-card')).toHaveLength(1);
    expect(root().querySelector('.home-room-card h3')?.textContent).toContain('111');
    fixture.componentInstance.category='all'; fixture.componentInstance.area='tigayon'; fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(root().querySelectorAll('.home-room-card')).toHaveLength(1);
    expect(root().querySelector('.home-room-card h3')?.textContent).toContain('112');
  });
  it('opens an accessible sign-up message from Explore more and returns focus on close', () => {
    load(); const trigger=root().querySelector<HTMLButtonElement>('.home-explore-button')!;
    trigger.focus(); trigger.click(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    const dialog=root().querySelector<HTMLDialogElement>('.booking-modal')!;
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe('signup-prompt-title');
    expect(dialog.textContent).toContain('Sign up to explore more rooms');
    expect(dialog.textContent).toContain('You need a tenant account');
    expect(navigate).not.toHaveBeenCalled();
    expect(root().querySelector('.modal-dismiss')).toBeNull();
    root().querySelector<HTMLButtonElement>('.booking-modal .modal-close')!.click(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(root().querySelector('.booking-modal')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
  it('links the prompt to signup and login and closes with Escape', () => {
    load(); fixture.componentInstance.exploreMore(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    root().querySelector<HTMLButtonElement>('.home-signup-action')!.click(); expect(navigate).toHaveBeenCalledWith('/auth/signup');
    root().querySelector<HTMLButtonElement>('.modal-link')!.click(); expect(navigate).toHaveBeenCalledWith('/auth/login');
    root().querySelector('.booking-modal')!.dispatchEvent(new Event('cancel',{cancelable:true})); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(fixture.componentInstance.bookingPrompt()).toBe(false);
  });
  it('sends signed-in tenants directly to the full browse page', () => {
    load(); authenticated.set(true); user.set({role:'tenant'}); fixture.componentInstance.exploreMore(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(navigate).toHaveBeenCalledWith('/browse'); expect(root().querySelector('.booking-modal')).toBeNull();
  });
  it('shows an empty filter state and can reset back to eight rooms', () => {
    load(); fixture.componentInstance.category='single'; fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(root().querySelectorAll('.home-room-card')).toHaveLength(0);
    root().querySelector<HTMLButtonElement>('.empty-state button')!.click(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(root().querySelectorAll('.home-room-card')).toHaveLength(8);
  });
  it('keeps photo data out of the bounded browser preview cache', () => {
    load(); const cached=JSON.parse(localStorage.getItem('bhms_rooms_cache')!);
    expect(cached).toHaveLength(8); expect(cached.every((room:{image_urls:string[]})=>room.image_urls.length===0)).toBe(true);
    expect(fixture.componentInstance.rooms[0].image_urls).toHaveLength(1);
  });
  it('keeps browsing available when browser storage rejects writes', () => {
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new DOMException('Full','QuotaExceededError');});
    expect(load).not.toThrow(); expect(root().querySelectorAll('.home-room-card')).toHaveLength(8);
  });
  it('ends loading and shows a clear message when the room API fails', () => {
    http.expectOne('http://localhost:5000/api/rooms').flush({message:'Unavailable'},{status:503,statusText:'Unavailable'}); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(fixture.componentInstance.loading).toBe(false); expect(root().querySelector('.home-load-message')?.textContent).toContain('temporarily unavailable');
    expect(root().querySelector('.home-explore-button')).not.toBeNull();
  });
});
