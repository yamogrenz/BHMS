import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { AuthSessionService } from './auth-session.service';
import { SupportService } from './support.service';
describe('Support account isolation',()=>{
 let session:any,http:HttpTestingController,service:SupportService;
 beforeEach(()=>{session={token:signal('tenant-token'),user:signal({id:1,role:'tenant'})};TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:AuthSessionService,useValue:session}]});http=TestBed.inject(HttpTestingController);service=TestBed.inject(SupportService);TestBed.tick();});
 afterEach(()=>http.verify());
 it('loads the inbox with authorization and counts unread requests',()=>{
  const request=http.expectOne(service.api);expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');request.flush([{id:1,unread_count:4},{id:2,unread_count:0}]);expect(service.unread()).toBe(1);
 });
 it('ignores an old account response after switching accounts',()=>{
  const old=http.expectOne(service.api);session.user.set({id:3,role:'owner'});session.token.set('owner-token');TestBed.tick();const next=http.expectOne(service.api);old.flush([{id:1,unread_count:1}]);expect(service.tickets()).toEqual([]);next.flush([{id:3,unread_count:0}]);expect(service.tickets()[0].id).toBe(3);
 });
 it('clears sensitive inbox data on sign-out',()=>{
  http.expectOne(service.api).flush([{id:1,unread_count:1}]);session.token.set('');session.user.set(null);TestBed.tick();expect(service.tickets()).toEqual([]);expect(service.unread()).toBe(0);
 });
 it('archives only after explicit confirmation and excludes archived requests from the shared unread count',()=>{
  http.expectOne(service.api).flush([{id:1,unread_count:2},{id:2,unread_count:1}]);service.archive(1,true).subscribe();const patch=http.expectOne(service.api+'/1/inbox');expect(patch.request.body).toEqual({archived:true,confirmAction:true});expect(patch.request.headers.get('Authorization')).toBe('Bearer tenant-token');patch.flush({});expect(service.unread()).toBe(1);http.expectOne(service.api).flush([{id:1,is_archived:true,unread_count:2},{id:2,unread_count:1}]);
 });
 it('removes a support conversation from the local inbox after a confirmed server response',()=>{
  http.expectOne(service.api).flush([{id:1,unread_count:1}]);service.deleteConversation(1).subscribe();const request=http.expectOne(service.api+'/1/inbox');expect(request.request.method).toBe('DELETE');expect(request.request.body).toEqual({confirmDeletion:true});expect(service.tickets()).toHaveLength(1);request.flush({});expect(service.tickets()).toEqual([]);http.expectOne(service.api).flush([]);
 });

 it('ignores a delayed inbox mutation after switching accounts',()=>{
  http.expectOne(service.api).flush([{id:1,unread_count:1}]);service.archive(1,true).subscribe();const old=http.expectOne(service.api+'/1/inbox');session.user.set({id:3,role:'admin'});session.token.set('another-account');TestBed.tick();http.expectOne(service.api).flush([{id:1,unread_count:1}]);old.flush({});expect(service.tickets()[0].is_archived).not.toBe(true);expect(service.unread()).toBe(1);
 });

 it('sends recipient searches and admin contact messages to the dedicated authorized endpoints',()=>{
  http.expectOne(service.api).flush([]);
  service.recipients('Owner').subscribe();const search=http.expectOne(request=>request.url===service.api+'/recipients');
  expect(search.request.params.get('q')).toBe('Owner');expect(search.request.headers.get('Authorization')).toBe('Bearer tenant-token');search.flush([]);
  const body={recipientId:3,subject:'Permit update',category:'property',message:'Please update the current permit.',clientRequestId:'test-key'};
  service.contactUser(body).subscribe();const send=http.expectOne(service.api+'/contact-user');expect(send.request.method).toBe('POST');expect(send.request.body).toEqual(body);send.flush({id:4,reference:'SUP-PUBLIC'});
 });


 it('keeps empty and populated inboxes stable during background refreshes',()=>{
  expect(service.loading()).toBe(true);
  http.expectOne(service.api).flush([]);
  service.refresh();expect(service.loading()).toBe(false);
  http.expectOne(service.api).flush([{id:1,unread_count:1},{id:2,unread_count:0}]);
  const snapshot=service.tickets();
  service.refresh();service.refresh();expect(service.loading()).toBe(false);
  http.expectOne(service.api).flush([{id:1,unread_count:1},{id:2,unread_count:0}]);
  expect(service.tickets()).toBe(snapshot);
  service.refresh();http.expectOne(service.api).flush([{id:1,unread_count:2},{id:2,unread_count:0}]);
  expect(service.tickets()[0].unread_count).toBe(2);expect(service.tickets()[1]).toBe(snapshot[1]);
 });


 it('preserves the inbox when only profile fields change',()=>{
  http.expectOne(service.api).flush([{id:1,unread_count:1}]);const snapshot=service.tickets();
  session.user.set({...session.user(),full_name:'Updated name'});TestBed.tick();
  http.expectNone(service.api);expect(service.tickets()).toBe(snapshot);expect(service.loading()).toBe(false);
 });

});
