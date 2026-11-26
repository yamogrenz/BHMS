import { of } from 'rxjs';
import { ReviewsApi } from '../reviews/reviews-api.service';

import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { PropertyDiscoveryComponent } from './property-discovery.component';
import { BrowseRoom } from './browse-room';
const api='http://localhost:5000/api/boarding-houses/discover';
const properties=[
 {id:'10',name:'Garden House',address_line:'1 Road',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',description:'Sunny rooms',rules:'Quiet hours',amenities:['Wi-Fi'],property_images:['/uploads/property/garden.webp'],permit_images:['private-permit']},
 {id:'20',name:'Garden House',barangay:'Andagao',property_images:[]},
 {id:'30',name:'Town House',barangay:'Poblacion',property_images:[]},
];
const rooms: BrowseRoom[]=[
 {id:1,boarding_house_id:'10',owner_id:4,boarding_house_name:'Garden House',room_number:'101',room_type:'single',monthly_rate:2000,capacity:1,available_slots:1,status:'available'},
 {id:2,boarding_house_id:10,owner_id:4,boarding_house_name:'Garden House',room_number:'102',room_type:'bedspace',monthly_rate:1500,capacity:5,available_slots:0,status:'occupied'},
 {id:3,boarding_house_id:20,owner_id:5,boarding_house_name:'Garden House',room_number:'201',room_type:'double',monthly_rate:3000,capacity:2,available_slots:2,status:'available'},
];
describe('Property discovery',()=>{
 beforeEach(()=>{vi.useFakeTimers();TestBed.configureTestingModule({imports:[PropertyDiscoveryComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:ReviewsApi,useValue:{listing:()=>of({summary:{average:null,count:0},records:[],hasMore:false})}}]});});
 afterEach(()=>{TestBed.inject(HttpTestingController).verify();vi.useRealTimers();});
 function setup(){const fixture=TestBed.createComponent(PropertyDiscoveryComponent),http=TestBed.inject(HttpTestingController);fixture.componentRef.setInput('rooms',rooms);fixture.componentRef.setInput('roomsLoaded',true);fixture.componentRef.setInput('saveReady',true);fixture.componentRef.setInput('saved',new Set([2]));http.expectOne(api).flush(properties);fixture.detectChanges();return {fixture,http,component:fixture.componentInstance,root:fixture.nativeElement as HTMLElement};}
 it('groups rooms by property ID and shows correct slots/rates without mixing same-name properties',()=>{
  const {fixture,component,root}=setup();expect(root.querySelectorAll('.property-card')).toHaveLength(3);
  const first=component.properties()[0],second=component.properties()[1];expect(component.propertyRooms(first).map(r=>r.id)).toEqual([1,2]);expect(component.propertyRooms(second).map(r=>r.id)).toEqual([3]);expect(component.slots(first)).toBe(1);expect(component.rates(first)).toEqual({min:1500,max:2000,unit:'/ month'});expect(component.rates(component.properties()[2])).toBeNull();fixture.destroy();
 });
 it('combines property/location search with barangay, room type and budget and resets them',()=>{
  const {fixture,component}=setup();component.query='garden';component.roomType='single';component.maxPrice='2500';component.barangay=' ESTANCIA ';expect(component.filtered().map(p=>p.id)).toEqual([10]);component.query='Andagao';expect(component.filtered()).toEqual([]);component.reset();component.query='poblacion';expect(component.filtered().map(p=>p.id)).toEqual([30]);component.reset();expect(component.filtered()).toHaveLength(3);fixture.destroy();
 });
 it('opens public property photos and information with all listed rooms including full rooms',()=>{
  const {fixture,root}=setup();root.querySelector<HTMLButtonElement>('.property-card')!.click();fixture.detectChanges();expect(root.querySelector('.property-detail-heading h2')?.textContent).toBe('Garden House');expect(root.querySelectorAll('.property-room')).toHaveLength(2);expect(root.querySelector('app-room-photos img')?.getAttribute('src')).toContain('/uploads/property/garden.webp');expect(root.textContent).toContain('Wi-Fi');expect(root.innerHTML).not.toContain('private-permit');expect(root.querySelector('.full-room .room-action')?.textContent).toContain('Notify me');fixture.destroy();
 });
 it('opens the exact room and delegates saved-room changes without reserving it',()=>{
  const {fixture,component,root}=setup();const open=vi.fn(),save=vi.fn();component.roomOpened.subscribe(open);component.saveRequested.subscribe(save);root.querySelector<HTMLButtonElement>('.property-card')!.click();fixture.detectChanges();root.querySelector<HTMLButtonElement>('.room-open')!.click();expect(open).toHaveBeenCalledWith(rooms[0]);const fullSave=root.querySelectorAll<HTMLButtonElement>('.save-room')[1];expect(fullSave.getAttribute('aria-pressed')).toBe('true');fullSave.click();expect(save).toHaveBeenCalledWith(2);fixture.destroy();
 });
 it('shows an empty property without inventing rates or enabling message-owner for an unknown owner',()=>{
  const {fixture,root}=setup();root.querySelectorAll<HTMLButtonElement>('.property-card')[2].click();fixture.detectChanges();expect(root.textContent).toContain('No rooms are publicly listed');expect(root.textContent).not.toContain('Message owner');root.querySelector<HTMLButtonElement>('.property-detail-heading button')!.click();fixture.detectChanges();expect(root.querySelectorAll('.property-card')).toHaveLength(3);fixture.destroy();
 });
 it('refreshes availability and removes a property that is no longer publicly listed',()=>{
  const {fixture,http,component,root}=setup();root.querySelector<HTMLButtonElement>('.property-card')!.click();fixture.detectChanges();component.load();http.expectOne(api).flush(properties.slice(1));fixture.detectChanges();expect(component.selected()).toBeNull();expect(root.querySelectorAll('.property-card')).toHaveLength(2);expect(root.textContent).toContain('no longer publicly listed');fixture.destroy();
 });
 it('retains the last successful property list during a recoverable error',()=>{
  const {fixture,http,component,root}=setup();component.load();http.expectOne(api).flush({},{status:503,statusText:'Unavailable'});fixture.detectChanges();expect(root.querySelectorAll('.property-card')).toHaveLength(3);expect(root.textContent).toContain('Retrying automatically');fixture.destroy();
 });

 it('keeps open property details and the chosen photo stable while automatically refreshing',()=>{
  const {fixture,http,component,root}=setup();
  root.querySelector<HTMLButtonElement>('.property-card')!.click();fixture.detectChanges();
  const selected=component.selected(),photo=root.querySelector('app-room-photos img');
  component.load();expect(component.loading()).toBe(false);
  http.expectOne(api).flush(JSON.parse(JSON.stringify(properties)));fixture.detectChanges();
  expect(component.selected()).toBe(selected);expect(root.querySelector('app-room-photos img')).toBe(photo);
  expect(root.querySelector('.property-detail-heading h2')?.textContent).toBe('Garden House');
  fixture.destroy();
 });

});
