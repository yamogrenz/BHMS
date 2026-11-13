import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TenantBrowseComponent } from './tenant-browse.component';
import { MessagingService } from '../../services/messaging.service';

const api = 'http://localhost:5000/api';
const rooms = [
  {id:1,owner_id:9,room_number:'101',room_type:'single',boarding_house_name:'Kalibo Garden',monthly_rate:3500,capacity:1,available_slots:1,status:'available',gender_restriction:'female',description:'Furnished with a sunny window.',image_urls:[]},
  {id:2,owner_id:9,room_number:'room 102',room_type:'double',boarding_house_name:'Kalibo Garden',monthly_rate:2000,capacity:2,available_slots:0,status:'available',gender_restriction:'mixed',description:'Long room details. '.repeat(100),image_urls:[]},
  {id:3,room_number:'B-3',room_type:'bedspace',boarding_house_name:'Town House',monthly_rate:1500,capacity:5,available_slots:3,status:'available',gender_restriction:'male',description:'Wi-Fi included.',image_urls:[]},
];

describe('Tenant room browsing', () => {
  const navigate = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers(); navigate.mockReset();
    TestBed.configureTestingModule({imports:[TenantBrowseComponent],providers:[provideHttpClient(),provideHttpClientTesting(),
      {provide:Router,useValue:{navigate}}, {provide:MessagingService,useValue:{}}]});
  });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); });
  function setup() {
    const fixture = TestBed.createComponent(TenantBrowseComponent), http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('token','tenant-test'); http.expectOne(api+'/rooms').flush(rooms); fixture.detectChanges();
    http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:[]});http.expectOne(api+'/rooms/saved').flush({roomIds:[]});fixture.detectChanges();
    return {fixture,http,component:fixture.componentInstance,root:fixture.nativeElement as HTMLElement};
  }
  it('switches between room and property views without changing saved-room mode',()=>{
    const {fixture,http,component,root}=setup();
    root.querySelectorAll<HTMLButtonElement>('.browse-views button')[1].click();fixture.detectChanges();
    http.expectOne(api+'/boarding-houses/discover').flush([]);fixture.detectChanges();
    expect(root.querySelector('app-property-discovery')).not.toBeNull();expect(root.querySelector('.browse-room-grid')).toBeNull();
    root.querySelector<HTMLButtonElement>('.browse-views button')!.click();fixture.detectChanges();expect(root.querySelectorAll('.room-card')).toHaveLength(3);
    fixture.componentRef.setInput('savedOnly',true);fixture.detectChanges();expect(root.querySelector('.browse-views')).toBeNull();expect(component.selected()).toBeNull();fixture.destroy();
  });
  it('opens a composer while preserving room details, browse filters and property selection',()=>{
    const {fixture,component}=setup();component.query='garden';component.maxPrice='4000';component.browseView='properties';component.openRoom(rooms[0]);component.messageOwner(rooms[0]);expect(component.messageRoom()?.id).toBe(1);expect(component.selected()?.id).toBe(1);expect(navigate).not.toHaveBeenCalled();component.closeMessage();expect(component.messageRoom()).toBeNull();expect(component.selected()?.id).toBe(1);expect(component.query).toBe('garden');expect(component.maxPrice).toBe('4000');expect(component.browseView).toBe('properties');fixture.destroy();
  });
  it('uses a property-only message context and refuses unknown owners',()=>{
    const {fixture,component}=setup();component.messageOwner(rooms[0],true);expect(component.messagePropertyOnly).toBe(true);component.closeMessage();component.messageOwner(rooms[2]);expect(component.messageRoom()).toBeNull();expect(component.notice()).toContain('not available');fixture.destroy();
  });
  it('returns to the tenant dashboard overview using the new navigation button', () => {
    const {fixture,root} = setup(); root.querySelector<HTMLButtonElement>('.browse-back')!.click();
    expect(navigate).toHaveBeenCalledWith(['/dashboard'],{queryParams:{tab:'overview'}}); fixture.destroy();
  });
  it('saves rooms without opening details and restores the saved state from the server',()=>{
    const {fixture,http,component,root}=setup();
    const button=root.querySelector<HTMLButtonElement>('.room-save')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');button.click();fixture.detectChanges();
    const request=http.expectOne(api+'/rooms/1/saved');expect(request.request.method).toBe('PUT');expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-test');expect(component.selected()).toBeNull();
    button.click();http.expectNone(api+'/rooms/1/saved');
    request.flush({roomId:1,saved:true});fixture.detectChanges();
    expect(button.getAttribute('aria-pressed')).toBe('true');expect(component.savedRooms.feedback()).toContain('Room saved');
    component.savedRooms.refresh();http.expectOne(api+'/rooms/saved').flush({roomIds:['1']});fixture.detectChanges();expect(button.getAttribute('aria-pressed')).toBe('true');fixture.destroy();
  });
  it('shows only saved rooms in the dashboard mode, supports details and removes bookmarks',()=>{
    const {fixture,http,component,root}=setup();fixture.componentRef.setInput('savedOnly',true);fixture.detectChanges();
    expect(root.querySelector('.browse-empty h3')?.textContent).toContain('No saved rooms yet');
    component.savedRooms.toggle(2);http.expectOne(api+'/rooms/2/saved').flush({roomId:2,saved:true});fixture.detectChanges();
    expect(root.querySelectorAll('.room-card')).toHaveLength(1);expect(root.querySelector('.browse-navigation')).toBeNull();
    root.querySelector<HTMLButtonElement>('.room-card .photo')!.click();fixture.detectChanges();
    expect(root.querySelector('.room-details-card')).not.toBeNull();expect(root.querySelector('.detail-save')?.textContent).toContain('Remove from saved');
    root.querySelector<HTMLButtonElement>('.detail-save')!.click();
    const request=http.expectOne(api+'/rooms/2/saved');expect(request.request.method).toBe('DELETE');request.flush({roomId:2,saved:false});component.closeRoom();fixture.detectChanges();
    expect(root.querySelectorAll('.room-card')).toHaveLength(0);root.querySelector<HTMLButtonElement>('.saved-browse-link')!.click();expect(navigate).toHaveBeenCalledWith(['/browse']);fixture.destroy();
  });
  it('retains the saved state when removal fails and shows recoverable feedback',()=>{
    const {fixture,http,component}=setup();component.savedRooms.refresh();http.expectOne(api+'/rooms/saved').flush({roomIds:[1]});
    component.savedRooms.toggle(1);http.expectOne(api+'/rooms/1/saved').flush({}, {status:503,statusText:'Unavailable'});
    expect(component.savedRooms.ids().has(1)).toBe(true);expect(component.savedRooms.busy().size).toBe(0);expect(component.savedRooms.feedback()).toContain('Please try again');fixture.destroy();
  });
  it('starts with filters instead of the intro banner while retaining navigation and room results', () => {
    const {fixture,root}=setup();expect(root.querySelector('.browse-heading')).toBeNull();expect(root.querySelector('.browse-live')).toBeNull();
    expect(root.textContent).not.toContain('Find a room that fits.');expect(root.querySelector('.inventory-heading .filter-search-button')).not.toBeNull();expect(root.querySelector('.filter-panel input[type="search"]')).toBeNull();
    expect(root.querySelectorAll('.room-card')).toHaveLength(3);expect(root.querySelector('.browse-back')).not.toBeNull();fixture.destroy();
  });
  it('has no manual refresh button and keeps the clear-filters action available when needed', () => {
    const {fixture,root,component}=setup();expect(root.querySelector('.browse-refresh')).toBeNull();expect(root.querySelector('[aria-label="Refresh room availability"]')).toBeNull();
    component.query='101';fixture.changeDetectorRef.markForCheck();fixture.detectChanges();expect(root.querySelector('.browse-clear')).not.toBeNull();fixture.destroy();
  });
  it('searches room numbers, properties, types and descriptions without case or whitespace sensitivity', () => {
    const {fixture,component} = setup();
    for (const [query,ids] of [[' 101 ',[1]],['SUNNY',[1]],['garden',[1,2]],['bedspace',[3]] ] as const) {
      component.query=query; expect(component.filtered().map(room=>room.id)).toEqual(ids);
    }
    component.query=' '; expect(component.filtered()).toHaveLength(3); fixture.destroy();
  });
  it('combines budget and barangay filters and clears them from the results header', () => {
    const {fixture,component,root} = setup(); component.rooms.update(records=>records.map(record=>({...record,barangay:record.id===3?'Tigayon':'Poblacion'}))); component.maxPrice='2000'; component.barangay='Tigayon'; fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(root.querySelectorAll('.room-card')).toHaveLength(1); expect(component.filtered()[0].id).toBe(3);
    root.querySelector<HTMLButtonElement>('.browse-clear')!.click(); fixture.detectChanges();
    expect(component.hasFilters()).toBe(false); expect(root.querySelectorAll('.room-card')).toHaveLength(3); fixture.destroy();
  });
  it('filters room types alongside search, budget and barangay, and resets the selection', () => {
    const {fixture,component,root}=setup();
    component.rooms.update(records=>records.map(record=>({...record,barangay:'Poblacion'})));
    const select=root.querySelector<HTMLSelectElement>('.browse-room-type')!;
    expect([...select.options].map(option=>option.textContent?.trim())).toEqual(['All room types','Single','Double','Bedspace','Studio','Transient']);
    select.value='bedspace';select.dispatchEvent(new Event('change'));fixture.detectChanges();
    expect(component.filtered().map(record=>record.id)).toEqual([3]);expect(component.hasFilters()).toBe(true);
    component.query='town';component.maxPrice='1500';component.barangay='Poblacion';
    expect(component.filtered().map(record=>record.id)).toEqual([3]);
    component.maxPrice='1000';expect(component.filtered()).toHaveLength(0);
    component.resetFilters();expect(component.roomType).toBe('');expect(component.hasFilters()).toBe(false);expect(component.filtered()).toHaveLength(3);
    component.roomType='double';expect(component.filtered().map(record=>record.id)).toEqual([2]);
    component.roomType='studio';expect(component.filtered()).toHaveLength(0);fixture.destroy();
  });
  it('displays the property address on each card and in full details, and searches locations', () => {
    const {fixture,component,root}=setup();
    component.rooms.update(records=>records.map(record=>({...record,address_line:'12 Mabini Street',barangay:'Poblacion',municipality:'Kalibo',province:'Aklan'})));
    fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(root.querySelector('.browse-location')?.textContent).toContain('12 Mabini Street, Poblacion, Kalibo, Aklan');
    expect(root.querySelector('.browse-location')?.getAttribute('title')).toBe('12 Mabini Street, Poblacion, Kalibo, Aklan');
    for(const query of ['mabini','poblacion','aklan']) { component.query=query; expect(component.filtered()).toHaveLength(3); }
    root.querySelector<HTMLButtonElement>('.room-card h3 button')!.click(); fixture.detectChanges();
    expect(root.querySelector('.browse-detail-location')?.textContent).toContain('12 Mabini Street, Poblacion, Kalibo, Aklan');fixture.destroy();
  });
  it('replaces restrictions with a sorted, deduplicated barangay dropdown and matches normalized locations', () => {
    const {fixture,component,root}=setup();component.rooms.update(records=>records.map((record,index)=>({...record,barangay:[' Tigayon ','poblacion','TIGAYON'][index]})));
    fixture.changeDetectorRef.markForCheck();fixture.detectChanges();
    const select=root.querySelector<HTMLSelectElement>('.browse-barangay')!;
    expect([...select.options].map(option=>option.textContent)).toEqual(['All barangays','poblacion','Tigayon']);
    expect(root.textContent).not.toContain('Tenant restriction');select.value='Tigayon';select.dispatchEvent(new Event('change'));fixture.detectChanges();
    expect(component.filtered().map(record=>record.id)).toEqual([1,3]);expect(component.hasFilters()).toBe(true);fixture.destroy();
  });
  it('handles missing location data without excluding listings or inventing a location', () => {
    const {fixture,component,root}=setup();expect(component.barangays()).toEqual([]);
    expect(root.querySelector('.browse-location')?.textContent).toContain('Location not provided');
    expect(component.location({...rooms[0],barangay:null,municipality:'Kalibo'})).toBe('Kalibo');
    component.barangay='Poblacion';expect(component.filtered()).toHaveLength(0);expect(component.barangays()).toEqual(['Poblacion']);
    component.resetFilters();expect(component.filtered()).toHaveLength(3);fixture.destroy();
  });
  it('keeps the chosen barangay when automatic refresh removes the last matching room', () => {
    const {fixture,http,component}=setup();component.barangay='Poblacion';component.load();
    http.expectOne(api+'/rooms').flush([{...rooms[0],barangay:'Tigayon'}]);http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:[]});http.expectOne(api+'/rooms/saved').flush({roomIds:[]});
    expect(component.barangay).toBe('Poblacion');expect(component.barangays()).toEqual(['Poblacion','Tigayon']);expect(component.filtered()).toHaveLength(0);fixture.destroy();
  });
  it('shows accurate capacity badges and disables booking for full rooms', () => {
    const {fixture,root,component} = setup(), cards=root.querySelectorAll<HTMLElement>('.room-card');
    expect([...cards].map(card=>card.querySelector('.browse-availability')!.textContent)).toEqual(['1 slot open','Full','3 slots open']);
    expect((cards[1].querySelector('.book') as HTMLButtonElement).disabled).toBe(true);
    expect(cards[1].querySelector('.visit')).toBeNull();expect(cards[1].classList.contains('is-full')).toBe(true);
    expect(cards[1].querySelector('.book')?.textContent).toBe('Fully Booked');expect(cards[1].querySelector('.waitlist')?.textContent).toContain('Notify me when available');
    expect(cards[1].querySelector('h3')?.textContent).toContain('room 102'); expect(cards[1].textContent).not.toContain('Room room');
    component.book(rooms[1]); expect(component.bookingRoom()).toBeNull(); fixture.destroy();
  });
  it('keeps long descriptions in a compact preview and exposes full details through a native button', () => {
    const {fixture,root} = setup(); const card=root.querySelectorAll('.room-card')[1];
    expect(card.querySelector('.browse-description')?.textContent).toContain(rooms[1].description);
    card.querySelector<HTMLButtonElement>('h3 button')!.click(); fixture.detectChanges();
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBe('browse-detail-title');
    expect(root.querySelector('.room-details-card')?.textContent).toContain(rooms[1].description); fixture.destroy();
  });
  it('opens visit and booking actions without also opening the room details', () => {
    const {fixture,root,component}=setup(); root.querySelector<HTMLButtonElement>('.room-card .visit')!.click(); fixture.detectChanges();
    expect(component.visitRoom()?.id).toBe(1); expect(component.selected()).toBeNull(); component.cancelVisitRequest();
    root.querySelector<HTMLButtonElement>('.room-card .book')!.click(); fixture.detectChanges();
    expect(component.bookingRoom()?.id).toBe(1); expect(component.selected()).toBeNull(); fixture.destroy();
  });
  it('shows the selected room, property and rent in both compact request forms',()=>{
    const {fixture,root,component}=setup();component.requestVisit(rooms[0]);fixture.detectChanges();
    expect(root.querySelector('.visit-request-card')?.getAttribute('aria-labelledby')).toBe('visit-request-title');
    expect(root.querySelector('.request-room-summary')?.textContent).toContain('Room 101');expect(root.querySelector('.request-room-summary')?.textContent).toContain('Kalibo Garden');
    expect(root.querySelector('.request-room-rent')?.textContent).toContain('3,500');expect(root.querySelector('.visit-request-card .request-body')).not.toBeNull();expect(root.querySelector('.request-actions')).not.toBeNull();
    component.cancelVisitRequest();component.book(rooms[0]);fixture.detectChanges();
    expect(root.querySelector('.booking-request-card')?.getAttribute('role')).toBe('dialog');expect(root.querySelector('#booking-request-title')?.textContent).toBe('Booking request');
    expect(root.querySelector('.request-room-summary')?.textContent).toContain('Room 101');expect(root.querySelector('.request-tenant-note')?.textContent).toContain('1 tenant');fixture.destroy();
  });
  it('enables a valid visit request and sends the existing schedule/message payload',async()=>{
    const {fixture,root,component,http}=setup();component.requestVisit(rooms[0]);fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();
    expect(root.querySelector<HTMLButtonElement>('.request-actions .book')!.disabled).toBe(true);
    component.preferredVisitDate='2026-11-05';component.preferredVisitTime='14:30';component.visitMessage='Please confirm the viewing.';fixture.changeDetectorRef.markForCheck();fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();
    expect(root.querySelector<HTMLButtonElement>('.request-actions .book')!.disabled).toBe(false);root.querySelector<HTMLButtonElement>('.request-actions .book')!.click();
    const request=http.expectOne(api+'/visits');expect(request.request.body).toEqual({roomId:1,preferredVisitDate:'2026-11-05',preferredVisitTime:'14:30',message:'Please confirm the viewing.'});expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-test');request.flush({});
    expect(component.visitRoom()).toBeNull();fixture.destroy();
  });
  it('requires fixed-stay details and rules consent, and submits the selected purpose for one tenant',async()=>{
    const {fixture,root,component,http}=setup();component.book(rooms[0]);fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();
    expect(root.querySelector<HTMLButtonElement>('.request-actions .book')!.disabled).toBe(true);
    component.moveInDate='2026-11-05';component.lengthOfStayMonths='3';component.bookingNotes='Near a window if possible.';fixture.changeDetectorRef.markForCheck();fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();
    expect(root.querySelector<HTMLButtonElement>('.request-actions .book')!.disabled).toBe(true);
    root.querySelectorAll<HTMLButtonElement>('.purpose-field button')[1].click();root.querySelector<HTMLInputElement>('[name=rulesAccepted]')!.click();fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();
    expect(root.querySelectorAll('.purpose-field button')[1].getAttribute('aria-pressed')).toBe('true');expect(root.querySelector<HTMLButtonElement>('.request-actions .book')!.disabled).toBe(false);root.querySelector<HTMLButtonElement>('.request-actions .book')!.click();
    const request=http.expectOne(api+'/bookings');expect(request.request.body).toEqual({roomId:1,moveInDate:'2026-11-05',numberOfOccupants:1,lengthOfStayMonths:3,isOpenEnded:false,primaryPurpose:'working_professional',notes:'Near a window if possible.',houseRulesAccepted:true});request.flush({});expect(component.bookingRoom()).toBeNull();fixture.destroy();
  });
  it('supports open-ended stays and switches from booking to a visit request without sending a booking',async()=>{
    const {fixture,root,component,http}=setup();component.book(rooms[0]);component.leaseDurationType='open_ended';component.moveInDate='2026-11-05';component.houseRulesAccepted=true;fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();
    expect(root.querySelector('[name=lengthOfStay]')).toBeNull();expect(root.querySelector('.open-ended-note')?.textContent).toContain('no move-out date');expect(root.querySelector<HTMLButtonElement>('.request-actions .book')!.disabled).toBe(false);
    root.querySelector<HTMLButtonElement>('.request-switch')!.click();fixture.detectChanges();expect(component.bookingRoom()).toBeNull();expect(component.visitRoom()?.id).toBe(1);http.expectNone(api+'/bookings');fixture.destroy();
  });
  it('closes the rules dialog first with Escape and keeps the booking draft',async()=>{
    const {fixture,root,component}=setup();component.book(rooms[0]);component.bookingNotes='Keep my draft';fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.terms-link')!.click();fixture.detectChanges();expect(root.querySelector('.booking-request-card')?.hasAttribute('inert')).toBe(true);expect(root.querySelector('.rules-modal')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));fixture.detectChanges();await fixture.whenStable();expect(root.querySelector('.rules-modal')).toBeNull();expect(component.bookingNotes).toBe('Keep my draft');expect(root.querySelector('.booking-request-card')?.hasAttribute('inert')).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));fixture.detectChanges();expect(component.bookingRoom()).toBeNull();fixture.destroy();
  });
  it('preserves the five-second refresh and stops polling after navigating away', () => {
    const {fixture,http,component} = setup(); vi.advanceTimersByTime(5000);
    http.expectOne(api+'/rooms').flush([{...rooms[0],available_slots:0}]);http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:[]});http.expectOne(api+'/rooms/saved').flush({roomIds:[]}); fixture.detectChanges();
    expect(component.isFull(component.rooms()[0])).toBe(true); fixture.destroy(); vi.advanceTimersByTime(10000); http.expectNone(api+'/rooms');
  });
  it('automatically removes both bottom-right messages after ten seconds without leaving the waitlist',()=>{
    const {fixture,root,component,http}=setup();vi.spyOn(component,'load').mockImplementation(()=>{});
    component.notice.set('Visit request sent.');component.waitlist.toggle(2);http.expectOne(api+'/rooms/2/waitlist').flush({roomId:2,joined:true});fixture.detectChanges();expect(root.querySelectorAll('.browse-feedback-notice')).toHaveLength(2);
    vi.advanceTimersByTime(9999);fixture.detectChanges();expect(root.querySelectorAll('.browse-feedback-notice')).toHaveLength(2);vi.advanceTimersByTime(1);fixture.detectChanges();
    expect(root.querySelector('.browse-feedback-stack')).toBeNull();expect(component.waitlist.joined().has(2)).toBe(true);fixture.destroy();
  });
  it('does not overlap refresh requests or hide the existing cards while updating', () => {
    const {fixture,http,component,root}=setup(); component.load(); component.load(); fixture.detectChanges();
    expect(root.querySelectorAll('.room-card')).toHaveLength(3); expect(root.querySelector('.room-grid')?.getAttribute('aria-busy')).toBe('true');
    http.expectOne(api+'/rooms').flush(rooms);http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:[]});http.expectOne(api+'/rooms/saved').flush({roomIds:[]}); expect(component.loading()).toBe(false); fixture.destroy();
  });
  it('shows a retryable loading error and distinct filtered empty state', () => {
    const {fixture,http,component,root}=setup(); component.load(); http.expectOne(api+'/rooms').flush({}, {status:503,statusText:'Unavailable'}); fixture.detectChanges();
    expect(component.loading()).toBe(false); expect(root.querySelector('[role="status"]')?.textContent).toContain('Could not load rooms');
    root.querySelector<HTMLButtonElement>('.browse-feedback-notice button')!.click(); fixture.detectChanges(); expect(component.notice()).toBe('');
    component.query='no-such-room'; fixture.changeDetectorRef.markForCheck(); fixture.detectChanges(); expect(root.querySelector('.browse-empty h3')?.textContent?.trim()).toBe('No matching rooms');
    root.querySelector<HTMLButtonElement>('.browse-empty button')!.click(); fixture.detectChanges(); expect(root.querySelectorAll('.room-card')).toHaveLength(3); fixture.destroy();
  });
  it('prevents submission when polling shows the selected booking room has become full', () => {
    const {fixture,http,component}=setup(); component.book(rooms[0]); component.moveInDate='2026-11-01'; component.leaseDurationType='open_ended'; component.houseRulesAccepted=true;
    component.load(); http.expectOne(api+'/rooms').flush([{...rooms[0],available_slots:0}]);http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:[]});http.expectOne(api+'/rooms/saved').flush({roomIds:[]}); component.submitBooking();
    http.expectNone(api+'/bookings'); expect(component.notice()).toContain('currently full'); fixture.destroy();
  });
  it('keeps occupied full listings visible, without allowing visits, and joins the persisted waitlist',()=>{
    const {fixture,http,component,root}=setup();component.load();http.expectOne(api+'/rooms').flush([{...rooms[1],status:'occupied'}]);http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:[]});http.expectOne(api+'/rooms/saved').flush({roomIds:[]});fixture.detectChanges();
    expect(root.querySelectorAll('.room-card')).toHaveLength(1);component.requestVisit(component.rooms()[0]);expect(component.visitRoom()).toBeNull();
    root.querySelector<HTMLButtonElement>('.waitlist')!.click();const request=http.expectOne(api+'/rooms/2/waitlist');expect(request.request.body).toEqual({consent:true});expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-test');request.flush({roomId:2,joined:true});fixture.detectChanges();
    expect(root.querySelector('.waitlist')?.textContent).toContain('Leave waitlist');expect(component.selected()).toBeNull();fixture.destroy();
  });
  it('normalizes live API string IDs for membership, duplicate-click protection and room refreshes',()=>{
    const {fixture,http,component,root}=setup();component.load();http.expectOne(api+'/rooms').flush([{...rooms[1],id:'2',owner_id:'9'}]);http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:['2']});http.expectOne(api+'/rooms/saved').flush({roomIds:[]});fixture.detectChanges();
    expect(component.rooms()[0].id).toBe(2);expect(component.rooms()[0].owner_id).toBe(9);expect(root.querySelector('.waitlist')?.textContent).toContain('Leave waitlist');
    root.querySelector<HTMLButtonElement>('.waitlist')!.click();const request=http.expectOne(api+'/rooms/2/waitlist');expect(request.request.method).toBe('DELETE');request.flush({roomId:2,joined:false});fixture.detectChanges();
    expect(root.querySelector('.waitlist')?.textContent).toContain('Notify me');expect(root.querySelector('.browse-feedback-stack')?.closest('main')).toBeNull();expect(root.querySelector('main .browse-feedback-notice')).toBeNull();fixture.destroy();
  });
});
