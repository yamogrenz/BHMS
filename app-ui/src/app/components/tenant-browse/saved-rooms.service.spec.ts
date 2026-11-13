import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SavedRoomsService } from './saved-rooms.service';
const api='http://localhost:5000/api/rooms';
describe('Account saved rooms',()=>{
  let http:HttpTestingController,service:SavedRoomsService;
  beforeEach(()=>{TestBed.configureTestingModule({providers:[SavedRoomsService,provideHttpClient(),provideHttpClientTesting()]});http=TestBed.inject(HttpTestingController);service=TestBed.inject(SavedRoomsService);});
  afterEach(()=>http.verify());
  it('clears account state and ignores old responses when another tenant signs in',()=>{
    service.connect('tenant-one');const old=http.expectOne(api+'/saved');service.connect('tenant-two');
    expect(service.ids().size).toBe(0);expect(service.ready()).toBe(false);
    http.expectOne(api+'/saved').flush({roomIds:[2]});old.flush({roomIds:[1]});expect([...service.ids()]).toEqual([2]);
    service.toggle(2);const removal=http.expectOne(api+'/2/saved');service.connect('tenant-three');http.expectOne(api+'/saved').flush({roomIds:[2]});
    removal.flush({roomId:2,saved:false});expect([...service.ids()]).toEqual([2]);expect(service.feedback()).toBe('');
  });
  it('does not overwrite a successful save with an older refresh response',()=>{
    service.connect('tenant-one');http.expectOne(api+'/saved').flush({roomIds:[]});service.refresh();const refresh=http.expectOne(api+'/saved');
    service.toggle(1);http.expectOne(api+'/1/saved').flush({roomId:1,saved:true});refresh.flush({roomIds:[]});expect([...service.ids()]).toEqual([1]);
  });
  it('recovers from failed loading without enabling unsafe guesses about saved state',()=>{
    service.connect('tenant-one');http.expectOne(api+'/saved').flush({}, {status:503,statusText:'Unavailable'});expect(service.ready()).toBe(false);expect(service.error()).toContain('Retrying');
    service.toggle(1);http.expectNone(api+'/1/saved');service.refresh();http.expectOne(api+'/saved').flush({roomIds:[1]});expect(service.ready()).toBe(true);expect(service.error()).toBe('');
  });
});
