import { TestBed } from '@angular/core/testing';
import { ElementRef, signal } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import { SupportComponent } from './support.component';
import { SupportService, SupportTicket } from '../../../services/support.service';
import { RecordActivityService } from '../../../services/record-activity.service';
describe('Customer support workspace',()=>{
 let fixture:ReturnType<typeof TestBed.createComponent<SupportComponent>>,panel:SupportComponent,service:any;
 const row={id:1,reference:'SUP-000001',subject:'Missing receipt',category:'payments',status:'open',requester_id:2,requester_name:'Tenant',requester_role:'tenant',version:1,created_at:'2026-11-06T10:00:00Z',updated_at:'2026-11-06T10:00:00Z',unread_count:1,last_message:'Support reply'} as SupportTicket;
 const messages=[{id:3,sender_id:4,sender_name:'Admin',sender_role:'admin',body:'Please check this payment.',internal:false,photos:[],created_at:row.created_at}];
 beforeEach(()=>{
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  service={session:{user:signal({id:2,role:'tenant'})},tickets:signal([row]),unread:signal(1),loading:signal(false),error:signal(''),refresh:vi.fn(),archive:vi.fn(()=>of({})),deleteConversation:vi.fn(()=>of({})),read:vi.fn(),detail:vi.fn(()=>of({...row,messages})),related:vi.fn(()=>of([])),create:vi.fn(()=>of({id:1,reference:row.reference})),reply:vi.fn(()=>of({})),status:vi.fn(()=>of({}))};
  TestBed.configureTestingModule({imports:[SupportComponent],providers:[{provide:SupportService,useValue:service},{provide:RecordActivityService,useValue:{open:vi.fn()}}]});
  fixture=TestBed.createComponent(SupportComponent);panel=fixture.componentInstance;fixture.detectChanges();
 });
 afterEach(()=>{fixture?.destroy();vi.restoreAllMocks();});
 it('combines search, status, category and unread filters',()=>{
  expect(panel.filtered().length).toBe(1);panel.query.set('missing');expect(panel.filtered().length).toBe(1);
  panel.statusFilter.set('resolved');expect(panel.filtered()).toEqual([]);panel.resetFilters();panel.query.set('does not match');expect(panel.filtered()).toEqual([]);
  panel.query.set('');panel.categoryFilter.set('account');expect(panel.filtered()).toEqual([]);
 });
 it('opens details in a conversation and acknowledges only displayed messages',()=>{
  panel.open(1);fixture.detectChanges();TestBed.tick();
  expect(panel.selected()?.reference).toBe(row.reference);expect(service.read).toHaveBeenCalledWith(1,3);
  expect(fixture.nativeElement.querySelector('.support-thread[open]')).toBeTruthy();
 });
 it('keeps a reply draft on error and uses the same request UUID for a retry',()=>{
  panel.open(1);fixture.detectChanges();panel.replyText='Please review my receipt.';service.reply.mockReturnValue(throwError(()=>({error:{message:'Try again'}})));
  panel.sendReply();const key=service.reply.mock.calls[0][1].clientRequestId;expect(panel.replyText).toBe('Please review my receipt.');expect(panel.error()).toBe('Try again');
  panel.sendReply();expect(service.reply.mock.calls[1][1].clientRequestId).toBe(key);
 });
 it('clears the reply after a successful send and refreshes the conversation',()=>{
  panel.open(1);fixture.detectChanges();panel.replyText='Thanks for checking this.';panel.sendReply();expect(panel.replyText).toBe('');expect(service.refresh).toHaveBeenCalled();expect(service.detail).toHaveBeenCalledTimes(2);
 });
 it('asks before discarding a draft and clears all fields after confirmation',()=>{
  panel.openCreate(new Event('click'));fixture.detectChanges();panel.subject='Unsaved request';panel.category='account';panel.message='Details of my concern';panel.relatedKey='lease:1';
  panel.closeCreate();expect(panel.discard()).toBe(true);expect(panel.createOpen()).toBe(true);
  panel.discardDraft();expect(panel.createOpen()).toBe(false);expect([panel.subject,panel.category,panel.message,panel.relatedKey]).toEqual(['','','','']);expect(panel.photos()).toEqual([]);
 });
 it('only exposes status management and private notes to admins',()=>{
  panel.open(1);fixture.detectChanges();expect(fixture.nativeElement.querySelector('.support-admin-actions')).toBeNull();
  service.session.user.set({id:4,role:'admin'});fixture.detectChanges();expect(fixture.nativeElement.querySelector('.support-admin-actions')).toBeTruthy();
 });
 it('requires confirmation before changing status and sends the current version',()=>{
  service.session.user.set({id:4,role:'admin'});panel.open(1);fixture.detectChanges();panel.requestStatus('resolved');expect(service.status).not.toHaveBeenCalled();panel.saveStatus();expect(service.status).toHaveBeenCalledWith(1,expect.objectContaining({status:'resolved',expectedVersion:1}));expect(panel.pendingStatus()).toBeNull();
 });
 it('provides reopening instead of the reply composer for resolved requests',()=>{
  service.detail.mockReturnValue(of({...row,status:'resolved',messages}));panel.open(1);fixture.detectChanges();expect(fixture.nativeElement.querySelector('.support-resolved')?.textContent).toContain('Reopen request');expect(fixture.nativeElement.querySelector('#support-reply')).toBeNull();
 });
 it('positions all admin replies on the right for both the requester and admin',()=>{
  const detail={...row,messages:[{...messages[0],id:1,sender_role:'tenant',sender_id:2},{...messages[0],id:2,sender_role:'admin',sender_id:4}]};
  service.detail.mockReturnValue(of(detail));panel.open(1);fixture.detectChanges();
  const bubbles=fixture.nativeElement.querySelectorAll('.support-message');
  expect(bubbles[0].classList.contains('support-message-admin')).toBe(false);
  expect(bubbles[1].classList.contains('support-message-admin')).toBe(true);
  service.session.user.set({id:4,role:'admin'});fixture.detectChanges();
  expect(bubbles[0].classList.contains('support-message-admin')).toBe(false);
  expect(bubbles[1].classList.contains('support-message-admin')).toBe(true);
 });
 it('opens at the newest message and follows attachment layout changes',()=>{
  const body=document.createElement('div');Object.defineProperty(body,'scrollHeight',{configurable:true,value:800});Object.defineProperty(body,'clientHeight',{value:200});
  vi.spyOn(panel,'threadBody').mockReturnValue(new ElementRef(body));
  panel.open(1);fixture.detectChanges();TestBed.tick();expect(body.scrollTop).toBe(800);
  Object.defineProperty(body,'scrollHeight',{value:1000});panel.attachmentLoaded();expect(body.scrollTop).toBe(1000);
 });
 it('keeps the reader position on background updates when reading earlier messages',()=>{
  const body=document.createElement('div');Object.defineProperty(body,'scrollHeight',{value:800});Object.defineProperty(body,'clientHeight',{value:200});
  vi.spyOn(panel,'threadBody').mockReturnValue(new ElementRef(body));panel.open(1);fixture.detectChanges();TestBed.tick();
  body.scrollTop=50;panel.trackConversationScroll();
  service.detail.mockReturnValue(of({...row,messages:[...messages,{...messages[0],id:4,body:'New support reply'}]}));
  (panel as any).loadDetail(1,true);fixture.detectChanges();TestBed.tick();expect(body.scrollTop).toBe(50);
  panel.attachmentLoaded();expect(body.scrollTop).toBe(50);
 });

 it('opens only the requested support conversation without rendering the workspace',async()=>{
  fixture.componentRef.setInput('threadOnly',true);fixture.componentRef.setInput('requestedRecord',{id:1,sequence:1});await fixture.whenStable();fixture.detectChanges();TestBed.tick();
  expect(fixture.nativeElement.querySelector('.support-workspace')).toBeNull();expect(fixture.nativeElement.querySelector('.support-thread[open]')).not.toBeNull();
  expect(service.detail).toHaveBeenCalledWith(1);expect(service.read).toHaveBeenCalledWith(1,3);
  const closed=vi.fn();panel.conversationClosed.subscribe(closed);panel.closeThread();expect(closed).toHaveBeenCalledOnce();
 });
 it('shows popup loading and errors, supports retry, and never acknowledges a failed load',async()=>{
  const response=new Subject();service.detail.mockReturnValue(response);fixture.componentRef.setInput('threadOnly',true);fixture.componentRef.setInput('requestedRecord',{id:1,sequence:1});await fixture.whenStable();fixture.detectChanges();TestBed.tick();
  expect(fixture.nativeElement.querySelector('.support-preview-state[open]')?.textContent).toContain('Opening conversation');expect(service.read).not.toHaveBeenCalled();
  response.error({error:{message:'Conversation unavailable'}});fixture.detectChanges();expect(fixture.nativeElement.textContent).toContain('Conversation unavailable');expect(service.read).not.toHaveBeenCalled();
  service.detail.mockReturnValue(of({...row,messages}));fixture.nativeElement.querySelector('.support-preview-state-body button').click();await fixture.whenStable();fixture.detectChanges();TestBed.tick();expect(fixture.nativeElement.querySelector('.support-thread[open]')).not.toBeNull();
 });
 it('keeps a popup reply until draft discard is confirmed',async()=>{
  fixture.componentRef.setInput('threadOnly',true);fixture.componentRef.setInput('requestedRecord',{id:1,sequence:1});await fixture.whenStable();fixture.detectChanges();TestBed.tick();
  const closed=vi.fn();panel.conversationClosed.subscribe(closed);panel.replyText='Unsent support reply';panel.closeThread();expect(closed).not.toHaveBeenCalled();expect(panel.discard()).toBe(true);
  panel.discard.set(false);expect(panel.replyText).toBe('Unsent support reply');panel.closeThread();panel.discardDraft();expect(closed).toHaveBeenCalledOnce();
 });

 it('requires confirmation for personal support archiving and deletion',()=>{
  service.session.user.set({id:4,role:'admin'});panel.open(1);panel.requestInboxAction('archive');expect(service.archive).not.toHaveBeenCalled();panel.inboxAction.set(null);expect(service.archive).not.toHaveBeenCalled();panel.requestInboxAction('archive');panel.saveInboxAction();expect(service.archive).toHaveBeenCalledWith(1,true);expect(panel.selected()).toBeNull();
  panel.open(1);panel.requestInboxAction('delete');expect(service.deleteConversation).not.toHaveBeenCalled();panel.saveInboxAction();expect(service.deleteConversation).toHaveBeenCalledWith(1);
 });
 it('keeps failed inbox actions open and refuses to discard an unsent reply',()=>{
  service.session.user.set({id:4,role:'admin'});panel.open(1);panel.replyText='Unsent reply';panel.requestInboxAction('delete');expect(panel.inboxAction()).toBeNull();panel.replyText='';service.archive.mockReturnValue(throwError(()=>({error:{message:'Try again'}})));panel.requestInboxAction('archive');panel.saveInboxAction();expect(panel.inboxAction()).toBe('archive');expect(panel.inboxError()).toBe('Try again');expect(panel.selected()?.id).toBe(1);
 });
 it('separates archived requests from the admin inbox and keeps restore available',()=>{
  service.session.user.set({id:4,role:'admin'});service.tickets.set([row,{...row,id:2,is_archived:true}]);expect(panel.filtered().map(t=>t.id)).toEqual([1]);panel.archiveView.set(true);expect(panel.filtered().map(t=>t.id)).toEqual([2]);expect(panel.archivedCount()).toBe(1);panel.open(1);panel.requestInboxAction('restore');panel.saveInboxAction();expect(service.archive).toHaveBeenCalledWith(1,false);
 });

});
