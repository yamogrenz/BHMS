import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { Conversation, MessagingService } from '../../services/messaging.service';
import { MessagesComponent } from './messages.component';

describe.each(['owner','tenant'])('Messaging inbox for %s', role=>{
  let chat:any, component:MessagesComponent, harness:RouterTestingHarness, root:HTMLElement;
  const person={id:3,full_name:'Unlinked Person',role,profile_image:undefined};
  const conversation:Conversation={id:18,contact_id:2,contact_name:'Alex Rivera',contact_role:role==='owner'?'tenant':'owner',updated_at:'2026-11-05T08:00:00Z',unread_count:2,recipient_last_read_id:0};
  const modalDescriptor=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),closeDescriptor=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(async()=>{
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.open=false;}});
    chat={conversations:signal([conversation,{...conversation,id:19,contact_name:'Archived Person',is_archived:true}]),loading: signal(false), inboxError: signal(''),refresh:vi.fn(),history:vi.fn(()=>of([])),markRead:vi.fn(()=>of(undefined)),
      contacts:vi.fn(()=>of([person])),archive:vi.fn((id:number,archived:boolean)=>{chat.conversations.update((rows:Conversation[])=>rows.map(c=>c.id===id?{...c,is_archived:archived}:c));return of(undefined);}),
      deleteConversation:vi.fn((id:number)=>{chat.conversations.update((rows:Conversation[])=>rows.filter(c=>c.id!==id));return of(undefined);})};
    TestBed.configureTestingModule({providers:[provideRouter([{path:'dashboard',component:MessagesComponent}]),{provide:MessagingService,useValue:chat},{provide:AuthSessionService,useValue:{user:signal({id:1,role})}}]});
    harness=await RouterTestingHarness.create('/dashboard?tab=messages');component=harness.routeDebugElement!.componentInstance;root=harness.routeNativeElement!;
  });
  afterEach(()=>{if(modalDescriptor)Object.defineProperty(HTMLDialogElement.prototype,'showModal',modalDescriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(closeDescriptor)Object.defineProperty(HTMLDialogElement.prototype,'close',closeDescriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');vi.restoreAllMocks();});
  it('shows received enquiry photos and opens a close-up without leaving the conversation',async()=>{
    const photo='data:image/webp;base64,UklGRg==';
    chat.history.mockReturnValue(of([{id:15,sender_id:2,body:'Regarding: Garden House',photos:[photo],created_at:'2026-11-10T08:00:00Z',client_message_id:'photo-message'}]));
    component.openChat(18);await harness.fixture.whenStable();harness.detectChanges();
    const image=root.querySelector<HTMLImageElement>('.chat-photos img');expect(image?.src).toBe(photo);
    root.querySelector<HTMLButtonElement>('.chat-photos button')!.click();harness.detectChanges();await harness.fixture.whenStable();harness.detectChanges();
    expect(root.querySelector<HTMLDialogElement>('.room-photo-viewer')?.open).toBe(true);
    root.querySelector<HTMLButtonElement>('.photo-viewer-close')!.click();harness.detectChanges();
    expect(component.selectedId()).toBe(18);expect(root.querySelector('.chat-photos img')).not.toBeNull();
  });
  it('keeps archived chats in a separate folder and restores them to Inbox',()=>{
    expect(component.filteredChats().map(c=>c.id)).toEqual([18]);
    component.setArchiveView(true);harness.detectChanges();expect(component.filteredChats().map(c=>c.id)).toEqual([19]);
    component.archiveConversation(component.filteredChats()[0]);expect(chat.archive).toHaveBeenCalledWith(19,false);
    component.setArchiveView(false);expect(component.filteredChats()).toHaveLength(2);
  });
  it('searches the directory as well as the existing inbox and opens compose for an unrelated same-role recipient',async()=>{
    root.querySelector<HTMLButtonElement>('.filter-search-button')!.click();harness.detectChanges();await harness.fixture.whenStable();
    const search=root.querySelector<HTMLInputElement>('.filter-inline-input')!;search.value='Unlinked';search.dispatchEvent(new Event('input',{bubbles:true}));
    await harness.fixture.whenStable();await new Promise(resolve=>setTimeout(resolve,300));await harness.fixture.whenStable();harness.detectChanges();
    expect(chat.contacts).toHaveBeenCalledWith('Unlinked');expect(root.querySelector('.directory-person')?.textContent).toContain('Unlinked Person');
    root.querySelector<HTMLButtonElement>('.directory-person')!.click();harness.detectChanges();
    expect(component.composing()).toBe(true);expect(component.recipient()).toEqual(person);expect(component.newDraft).toBe('');
    search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));harness.detectChanges();expect(component.directory()).toEqual([]);expect(component.directoryLoading()).toBe(false);
  });
  it('identifies a manager in People, the selected recipient and the conversation heading',async()=>{
    const manager = {...person, role:'owner', account_type:'manager'};
    chat.contacts.mockReturnValue(of([manager,{...person,id:4,role:'owner'},{...person,id:5,role:'tenant'}]));
    root.querySelector<HTMLButtonElement>('.filter-search-button')!.click();
    harness.detectChanges();
    await harness.fixture.whenStable();
    const input = root.querySelector<HTMLInputElement>('.filter-inline-input')!;
    input.value = 'Unlinked';
    input.dispatchEvent(new Event('input',{bubbles:true}));
    await new Promise(resolve=>setTimeout(resolve,300));
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(Array.from(root.querySelectorAll('.directory-person small'), el=>el.textContent?.trim()))
      .toEqual(['Manager','Property owner','Tenant']);
    root.querySelector<HTMLButtonElement>('.directory-person')!.click();
    harness.detectChanges();
    expect(root.querySelector('.selected-recipient small')?.textContent).toBe('Manager');
    component.closeNewMessage();
    chat.conversations.set([{...conversation,contact_role:'owner',account_type:'manager'}]);
    await harness.navigateByUrl('/dashboard?tab=messages&conversation=18');
    harness.detectChanges();
    expect(root.querySelector('.chat-contact-heading small')?.textContent).toBe('Manager');
  });
  it('requires confirmation before deleting and can cancel without deleting',()=>{
    component.requestDelete(conversation);harness.detectChanges();
    expect(root.querySelector('.conversation-delete-dialog')?.hasAttribute('open')).toBe(true);
    expect(chat.deleteConversation).not.toHaveBeenCalled();component.cancelDelete();
    expect(component.deleting()).toBeNull();expect(chat.deleteConversation).not.toHaveBeenCalled();
  });
  it('deletes only the chosen conversation after confirmation',()=>{
    component.requestDelete(conversation);component.confirmDelete();
    expect(chat.deleteConversation).toHaveBeenCalledExactlyOnceWith(18);expect(component.deleting()).toBeNull();
    expect(chat.conversations().map((c:Conversation)=>c.id)).toEqual([19]);
  });
  it('retains the confirmation and chat after a failed delete',()=>{
    chat.deleteConversation.mockImplementation(()=>throwError(()=>({error:{message:'Try again'}})));
    component.requestDelete(conversation);component.confirmDelete();
    expect(component.deleting()).toEqual(conversation);expect(component.deleteError()).toBe('Try again');
    expect(component.conversationBusy()).toBeNull();expect(chat.conversations()).toHaveLength(2);
  });
  it('shows archive errors without removing the conversation',()=>{
    chat.archive.mockImplementation(()=>throwError(()=>({error:{message:'Could not archive'}})));
    component.archiveConversation(conversation);expect(component.conversationError()).toBe('Could not archive');
    expect(component.filteredChats().map(c=>c.id)).toEqual([18]);expect(component.conversationBusy()).toBeNull();
  });
  it('does not archive from an action button until the confirmation is accepted',()=>{
    component.requestArchive(conversation);expect(chat.archive).not.toHaveBeenCalled();expect(component.archiving()?.id).toBe(18);component.cancelArchive();expect(chat.archive).not.toHaveBeenCalled();component.requestArchive(conversation);component.confirmArchive();expect(chat.archive).toHaveBeenCalledExactlyOnceWith(18,true);expect(component.archiving()).toBeNull();
  });
  it('retains the archive confirmation on a failed request',()=>{
    chat.archive.mockImplementation(()=>throwError(()=>({error:{message:'Could not archive'}})));component.requestArchive(conversation);component.confirmArchive();expect(component.archiving()?.id).toBe(18);expect(component.archiveError()).toBe('Could not archive');
  });

});
