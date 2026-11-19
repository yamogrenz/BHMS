import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter,Router } from '@angular/router';
import { of,Subject } from 'rxjs';
import { AuthSessionService } from '../../../services/auth-session.service';
import { MessagingService } from '../../../services/messaging.service';
import { ConversationPopupComponent } from './conversation-popup.component';

describe('Header conversation popup',()=>{
 const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
 const message={id:1,sender_id:2,body:'A message for this conversation',created_at:'2026-11-11T12:00:00Z',client_message_id:'incoming'};
 let chat:any;
 beforeEach(()=>{
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  chat={conversations:signal([{id:18,contact_id:2,contact_name:'Alex Tenant',contact_role:'tenant',unread_count:1,updated_at:message.created_at}]),loading: signal(false), inboxError: signal(''),refresh:vi.fn(),history:vi.fn(()=>of([message])),markRead:vi.fn(()=>of(undefined)),send:vi.fn(()=>of({...message,id:2,sender_id:1,body:'My reply'}))};
  TestBed.configureTestingModule({imports:[ConversationPopupComponent],providers:[provideRouter([]),{provide:MessagingService,useValue:chat},{provide:AuthSessionService,useValue:{user:signal({id:1,role:'owner'})}}]});
 });
 afterEach(()=>{TestBed.resetTestingModule();if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');});
 async function setup(){const fixture=TestBed.createComponent(ConversationPopupComponent);fixture.componentRef.setInput('conversationId',18);await fixture.whenStable();fixture.detectChanges();TestBed.tick();return {fixture,popup:fixture.componentInstance,thread:fixture.componentInstance.thread()!};}
 it('loads only the selected thread without navigating or showing the inbox',async()=>{
  const navigate=vi.spyOn(TestBed.inject(Router),'navigate');const {fixture,thread}=await setup();
  expect(thread.selectedId()).toBe(18);expect(chat.history).toHaveBeenCalledWith(18,undefined);expect(fixture.nativeElement.querySelector('.chat-inbox')).toBeNull();expect(fixture.nativeElement.textContent).toContain(message.body);expect(navigate).not.toHaveBeenCalled();fixture.destroy();
 });
 it('sends a reply and remains on the current page',async()=>{
  const navigate=vi.spyOn(TestBed.inject(Router),'navigate');const {fixture,thread}=await setup();thread.draft='My reply';thread.send();fixture.detectChanges();expect(chat.send).toHaveBeenCalledWith(18,'My reply',expect.any(String));expect(thread.draft).toBe('');expect(thread.messages().at(-1)?.body).toBe('My reply');expect(navigate).not.toHaveBeenCalled();fixture.destroy();
 });
 it('guards unsent drafts on close and allows keeping or discarding them',async()=>{
  const {fixture,popup,thread}=await setup(),closed=vi.fn();popup.closed.subscribe(closed);thread.draft='An unsent reply';popup.requestClose();expect(popup.discard()).toBe(true);expect(closed).not.toHaveBeenCalled();popup.discard.set(false);expect(thread.draft).toBe('An unsent reply');popup.requestClose();popup.finishClose();expect(closed).toHaveBeenCalledOnce();fixture.destroy();
 });
 it('retains a failed reply and prevents closing during a send',async()=>{
  const {fixture,popup,thread}=await setup(),pending=new Subject(),closed=vi.fn();popup.closed.subscribe(closed);chat.send.mockReturnValue(pending);thread.draft='Keep this reply';thread.send();popup.requestClose();expect(closed).not.toHaveBeenCalled();expect(popup.discard()).toBe(false);pending.error({error:{message:'Please retry'}});expect(thread.draft).toBe('Keep this reply');expect(thread.error()).toBe('Please retry');fixture.destroy();
 });
 it('ignores delayed history after the popup has been closed and destroyed',async()=>{
  const pending=new Subject();chat.history.mockReturnValue(pending);const {fixture,popup}=await setup();popup.requestClose();fixture.destroy();pending.next([message]);expect(chat.markRead).not.toHaveBeenCalled();pending.complete();
 });
});
