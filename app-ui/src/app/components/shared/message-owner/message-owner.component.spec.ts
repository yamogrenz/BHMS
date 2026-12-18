import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { MessageOwnerComponent as BrowseMessageComponent } from './message-owner.component';
import { ownerMessageFor } from './owner-message';
import { MessagingService } from '../../../services/messaging.service';
import { BrowseRoom } from '../../tenant-browse/browse-room';

const room: BrowseRoom = {id:1,owner_id:9,room_number:'room 101',boarding_house_name:'Garden House',room_type:'single',monthly_rate:2000,capacity:1,status:'available'};
describe('Browse message composer', () => {
  const messageAudience=vi.fn(),sendRecordInquiry=vi.fn(),sendInquiry=vi.fn(),contact=vi.fn(),startConversation=vi.fn(),send=vi.fn(),refresh=vi.fn(),navigate=vi.fn();
  const showModal=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
  const close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(() => {
    vi.useFakeTimers();
    messageAudience.mockReset().mockReturnValue(of({owner:{id:9,full_name:'Owner Nine',role:'owner'},hasManager:true,canReply:true}));
    sendRecordInquiry.mockReset();
    sendInquiry.mockReset().mockReturnValue(of({threadId:"42"}));
    for(const fn of [contact,startConversation,send,refresh,navigate])fn.mockReset();
    contact.mockReturnValue(of({id:9,full_name:'Owner Nine',role:'owner'}));
    startConversation.mockReturnValue(of(27));send.mockReturnValue(of({id:1}));navigate.mockResolvedValue(true);
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(){this.removeAttribute('open');}});
    TestBed.configureTestingModule({imports:[BrowseMessageComponent],providers:[{provide:Router,useValue:{navigate}},{provide:MessagingService,useValue:{contact,startConversation,send,refresh,sendInquiry,sendRecordInquiry,messageAudience}}]});
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    if(showModal)Object.defineProperty(HTMLDialogElement.prototype,'showModal',showModal);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
    document.body.style.overflow='';vi.useRealTimers();
  });
  function setup(propertyOnly=false, tenantRecipient=false, listing=false){
    const fixture=TestBed.createComponent(BrowseMessageComponent);
    if (listing) fixture.componentRef.setInput('listing',{propertyId:7,roomId:room.id,propertyOnly});
    fixture.componentRef.setInput('request',tenantRecipient ? {tenantId:10,context:'Garden House · Room 101'} : ownerMessageFor(room,propertyOnly));fixture.detectChanges();TestBed.tick();fixture.detectChanges();
    return {fixture,component:fixture.componentInstance,root:fixture.nativeElement as HTMLElement};
  }
  it('sends a visit inquiry to the shared thread with a confirmed PHT schedule',()=>{
    const fixture=TestBed.createComponent(BrowseMessageComponent);
    const record={id:17,kind:'visit',property:'Garden House',room:'101',status:'approved',date:'2026-12-17',time:'23:01:00',confirmed:true};
    fixture.componentRef.setInput('request',{ownerId:9,context:'Garden House',record});
    fixture.detectChanges();TestBed.tick();fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('11:01 PM PHT');
    const composer=fixture.componentInstance;
    sendRecordInquiry.mockReturnValue(of({propertyId:'5',threadId:'8'}));
    composer.teamDraft.set('Can I reschedule?');
    composer.send();
    expect(sendRecordInquiry).toHaveBeenCalledWith(record,9,'Can I reschedule?',expect.any(String));
    expect(startConversation).not.toHaveBeenCalled();
    composer.openConversation();
    expect(navigate).toHaveBeenCalledWith(['/dashboard'],{queryParams:{tab:'messages',inbox:'team',teamProperty:5,teamThread:8}});
    fixture.destroy();
  });
  it('attaches a record to a private owner conversation without sharing its text',()=>{
    const fixture=TestBed.createComponent(BrowseMessageComponent);
    const record={id:2,kind:'booking',property:'Garden House',room:'101',reference:'BK-2',status:'pending',date:'2026-12-20'};
    fixture.componentRef.setInput('request',{ownerId:9,context:'Garden House',record});
    fixture.detectChanges();TestBed.tick();
    const composer=fixture.componentInstance;
    composer.choosePrivate(true);
    composer.draft='Only for the owner';
    composer.send();
    expect(send).toHaveBeenCalledWith(27,'Only for the owner',expect.any(String),[],undefined,undefined,record);
    expect(composer.teamDraft()).toBe('');
    fixture.destroy();
  });
  it('only offers a private direct message for an owner-managed property',()=>{
    messageAudience.mockReturnValueOnce(of({owner:{id:9,public_id:'owner-uuid',full_name:'Owner Nine',role:'owner'},hasManager:false,canReply:false}));
    const {fixture,component,root}=setup(false,false,true);
    expect(root.querySelector('h2')?.textContent).toBe('Message owner');
    expect(root.querySelector('.audience')).toBeNull();
    expect(root.querySelector('.recipient')?.textContent).toContain('Owner Nine');
    component.draft='Private inquiry';
    component.send();
    expect(startConversation).toHaveBeenCalledWith('owner-uuid');
    expect(sendInquiry).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledOnce();
    fixture.destroy();
  });
  it('waits for a verified recipient and retries a failed lookup without sharing a draft',()=>{
    messageAudience.mockReturnValueOnce(throwError(()=>({status:503})));
    const {fixture,root,component}=setup(false,false,true);
    expect(root.querySelector('textarea')).toBeNull();
    expect(component.canSend()).toBe(false);
    root.querySelector<HTMLButtonElement>('.message-footer button')!.click();
    fixture.detectChanges();
    expect(component.shared()).toBe(true);
    fixture.destroy();
  });
  it('does not automatically send a shared draft when the last manager loses access',()=>{
    sendInquiry.mockReturnValueOnce(throwError(()=>({status:409,error:{code:'OWNER_ONLY'}})));
    const {fixture,component,root}=setup(false,false,true);
    component.teamDraft.set('Unsent question');
    component.send();fixture.detectChanges();
    expect(root.querySelector('.audience')).toBeNull();
    expect(component.draft).toBe('Unsent question');
    expect(startConversation).not.toHaveBeenCalled();
    component.send();
    expect(send).toHaveBeenCalledOnce();
    fixture.destroy();
  });
  it('defaults to the shared property inbox and opens the sent thread', async()=>{
    const {fixture, component, root}=setup(false,false,true);
    expect(root.textContent).toContain('authorized managers');
    expect(contact).not.toHaveBeenCalled();
    expect(sendInquiry).not.toHaveBeenCalled();
    await Promise.resolve();
    fixture.detectChanges();
    const input=root.querySelector('textarea')!;
    input.value='Can I visit?';
    input.dispatchEvent(new Event('input',{bubbles:true}));
    fixture.detectChanges();
    expect(component.teamDraft()).toBe('Can I visit?');
    const submit=root.querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(submit.disabled).toBe(false);
    submit.click();
    fixture.detectChanges();
    expect(sendInquiry).toHaveBeenCalledWith(7,1,false,'Can I visit?',expect.any(String));
    expect(startConversation).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Sent to the property team');
    component.openConversation();
    expect(navigate).toHaveBeenCalledWith(['/dashboard'],{queryParams:{tab:'messages',inbox:'team',teamProperty:7,teamThread:42}});
    fixture.destroy();
  });
  it('keeps private text separate and uses only direct messaging when sending privately',()=>{
    const {fixture,root,component}=setup(false,false,true);
    const buttons=root.querySelectorAll<HTMLButtonElement>('.audience button');
    buttons[1].click();fixture.detectChanges();
    expect(root.textContent).toContain('Owner Nine');
    component.draft='For the owner only';
    buttons[0].click();fixture.detectChanges();
    expect(component.canSend()).toBe(false);
    expect(root.querySelector('textarea')!.value).toBe('');
    buttons[1].click();fixture.detectChanges();
    component.send();
    expect(send).toHaveBeenCalledWith(27,expect.stringContaining('For the owner only'),expect.any(String));
    expect(sendInquiry).not.toHaveBeenCalled();
    fixture.destroy();
  });
  it('keeps a failed property inquiry and retries using its original key',()=>{
    const {fixture,component}=setup(true,false,true);
    sendInquiry.mockReturnValueOnce(throwError(()=>({status:0})));
    component.teamDraft.set('Is parking included?');
    component.send();
    expect(component.sent()).toBe(false);
    component.send();
    expect(sendInquiry.mock.calls[1]).toEqual(sendInquiry.mock.calls[0]);
    expect(sendInquiry.mock.calls[1][2]).toBe(true);
    expect(component.sent()).toBe(true);
    fixture.destroy();
  });
  it('uses the public UUID for both owner and tenant popup recipient lookup and sending',()=>{
    for(const role of ['owner','tenant'] as const){
      const id=role==='owner'?9:10,publicId='51f5869a-5dda-4e70-81f6-17780ec8dcee';
      contact.mockReturnValue(of({id,public_id:publicId,full_name:'Recipient',role}));
      const fixture=TestBed.createComponent(BrowseMessageComponent);
      fixture.componentRef.setInput('request',{...(role==='owner'?{ownerId:id}:{tenantId:id}),context:'Garden House',publicUserId:publicId});
      fixture.detectChanges();TestBed.tick();expect(contact).toHaveBeenLastCalledWith(publicId);
      fixture.componentInstance.draft='Hello';fixture.componentInstance.send();
      expect(startConversation).toHaveBeenLastCalledWith(publicId);fixture.destroy();
    }
  });
  it('preselects the exact owner and room without creating a conversation or navigating',()=>{
    const {fixture,root,component}=setup();expect(contact).toHaveBeenCalledWith(9);expect(root.textContent).toContain('Owner Nine');expect(component.context()).toBe('Garden House · room 101');expect(startConversation).not.toHaveBeenCalled();expect(navigate).not.toHaveBeenCalled();expect(root.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled).toBe(true);fixture.destroy();
  });
  it('preselects a tenant for the owner, sends photos and offers a return to the record',()=>{
    contact.mockReturnValue(of({id:10,full_name:'Tenant Ten',role:'tenant'}));
    const {fixture,component,root}=setup(false,true);
    expect(contact).toHaveBeenCalledWith(10);expect(root.querySelector('h2')?.textContent).toBe('Message tenant');
    expect(root.querySelector('.recipient-role')?.textContent).toBe('Tenant');expect(root.textContent).toContain('Sent privately to this tenant.');
    expect(root.querySelector('input[type=file]')).not.toBeNull();expect(startConversation).not.toHaveBeenCalled();
    const photo='data:image/png;base64,cGhvdG8=';component.photos.set([photo]);component.send();fixture.detectChanges();
    expect(startConversation).toHaveBeenCalledWith(10);expect(send).toHaveBeenCalledWith(27,'Regarding: Garden House · Room 101\n\n',expect.any(String),[photo]);
    expect(root.querySelector('.secondary')?.textContent).toBe('Back to record');expect(component.photos()).toEqual([]);expect(navigate).not.toHaveBeenCalled();fixture.destroy();
  });
  it('rejects an owner or a different tenant returned for a tenant enquiry',()=>{
    contact.mockReturnValueOnce(of({id:10,full_name:'Wrong role',role:'owner'})).mockReturnValueOnce(of({id:11,full_name:'Wrong tenant',role:'tenant'}));
    const {fixture,component}=setup(false,true);component.draft='Hello';expect(component.canSend()).toBe(false);expect(component.error()).toContain('tenant');
    component.loadRecipient();expect(component.canSend()).toBe(false);expect(startConversation).not.toHaveBeenCalled();fixture.destroy();
  });
  it('uses property context without inventing a room enquiry',()=>{
    const {fixture,component}=setup(true);expect(component.context()).toBe('Garden House');component.draft='Is there a shared kitchen?';component.send();expect(send).toHaveBeenCalledWith(27,'Regarding: Garden House\n\nIs there a shared kitchen?',expect.any(String));fixture.destroy();
  });
  it('sends once, stays on the current page and dismisses the popup only after successful explicit navigation',async ()=>{
    const pending=new Subject();send.mockReturnValue(pending);const {fixture,component,root}=setup();component.draft='  Is this room available?  ';component.send();component.send();expect(startConversation).toHaveBeenCalledTimes(1);expect(send).toHaveBeenCalledTimes(1);expect(component.busy()).toBe(true);expect(send.mock.calls[0][1]).toBe('Regarding: Garden House · room 101\n\nIs this room available?');
    pending.next({id:1});pending.complete();fixture.detectChanges();expect(component.sent()).toBe(true);expect(component.draft).toBe('');expect(refresh).toHaveBeenCalled();expect(navigate).not.toHaveBeenCalled();expect(root.textContent).toContain('Keep browsing');const closed=vi.fn();component.closed.subscribe(closed);component.openConversation();await Promise.resolve();expect(closed).toHaveBeenCalledOnce();expect(navigate).toHaveBeenCalledWith(['/dashboard'],{queryParams:{tab:'messages',conversation:27}});fixture.destroy();
  });
  it('retains the draft and reuses the request ID on retry after a failed send',()=>{
    send.mockReturnValueOnce(throwError(()=>new Error('Network timeout'))).mockReturnValueOnce(of({id:1}));const {fixture,component}=setup();component.draft='Can I arrange a visit?';component.send();expect(component.draft).toBe('Can I arrange a visit?');expect(component.error()).toContain('draft is kept');component.send();expect(startConversation).toHaveBeenCalledTimes(1);expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);expect(component.sent()).toBe(true);fixture.destroy();
  });
  it('uses a new request ID when the draft changes after failure',()=>{
    send.mockReturnValue(throwError(()=>new Error('offline')));const {fixture,component}=setup();component.draft='First question';component.send();component.draft='Different question';component.send();expect(send.mock.calls[0][2]).not.toBe(send.mock.calls[1][2]);fixture.destroy();
  });
  it('guards a nonempty draft on X or Escape and supports keep editing and discard',()=>{
    const {fixture,component,root}=setup();const closed=vi.fn();component.closed.subscribe(closed);component.draft='A draft';root.querySelector<HTMLButtonElement>('.dismiss')!.click();fixture.detectChanges();expect(closed).not.toHaveBeenCalled();expect(root.querySelector('app-editor-confirmation')).not.toBeNull();component.keepEditing();fixture.detectChanges();expect(component.draft).toBe('A draft');component.keydown(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}));fixture.detectChanges();root.querySelector<HTMLButtonElement>('.editor-confirm-action')!.click();expect(closed).toHaveBeenCalledTimes(1);fixture.destroy();
  });
  it('allows closing empty drafts and success without a confirmation',()=>{
    const {fixture,component}=setup();const closed=vi.fn();component.closed.subscribe(closed);component.draft='   ';component.requestClose();expect(closed).toHaveBeenCalledTimes(1);component.draft='Question';component.send();component.requestClose();expect(closed).toHaveBeenCalledTimes(2);expect(component.discard()).toBe(false);fixture.destroy();
  });
  it('blocks sending or closing while a send is pending',()=>{
    send.mockReturnValue(new Subject());const {fixture,component}=setup();const closed=vi.fn();component.closed.subscribe(closed);component.draft='Hello';component.send();component.requestClose();expect(closed).not.toHaveBeenCalled();component.openConversation();expect(navigate).not.toHaveBeenCalled();fixture.destroy();
  });
  it('fails closed for an unavailable or mismatched owner and supports lookup retry',()=>{
    contact.mockReturnValueOnce(throwError(()=>new Error('offline'))).mockReturnValueOnce(of({id:8,full_name:'Wrong owner',role:'owner'})).mockReturnValueOnce(of({id:9,full_name:'Owner Nine',role:'owner'}));const {fixture,component}=setup();component.draft='Hello';expect(component.canSend()).toBe(false);component.loadRecipient();expect(component.canSend()).toBe(false);component.loadRecipient();expect(component.canSend()).toBe(true);fixture.destroy();
  });
  function photoEvent(files: File[]): Event {
    return { target: { files, value: 'chosen' } } as unknown as Event;
  }
  it('reads selected photos, supports a photo-only enquiry, and clears them after sending',async()=>{
    const {fixture,component,root}=setup();vi.useRealTimers();
    const event=photoEvent([new File(['photo'], 'room.png', {type:'image/png'})]);
    await component.choosePhotos(event);fixture.detectChanges();
    expect((event.target as HTMLInputElement).value).toBe('');
    expect(component.photos()).toHaveLength(1);expect(component.canSend()).toBe(true);
    expect(root.querySelectorAll('.attachment img')).toHaveLength(1);
    const photos=[...component.photos()];component.send();
    expect(send).toHaveBeenCalledWith(27,expect.stringContaining('Regarding:'),expect.any(String),photos);
    expect(component.photos()).toEqual([]);expect(component.sent()).toBe(true);fixture.destroy();
  });
  it('rejects unsupported, oversized or excessive attachments without changing the selection',async()=>{
    const {fixture,component}=setup();vi.useRealTimers();
    const original='data:image/png;base64,b2xk';component.photos.set([original]);
    for(const files of [[new File(['text'],'document.svg',{type:'image/svg+xml'})],[Object.defineProperty(new File(['photo'], 'large.png', {type:'image/png'}), 'size', {value:100 * 1024 * 1024 + 1})],Array.from({length:3},()=>new File(['photo'],'room.png',{type:'image/png'}))]){
      await component.choosePhotos(photoEvent(files));expect(component.photos()).toEqual([original]);expect(component.error()).toMatch(/up to 3|100 MB|valid/);
    }
    fixture.destroy();
  });
  it('protects photo-only drafts on close and allows removal before sending',()=>{
    const {fixture,component,root}=setup();component.photos.set(['data:image/png;base64,cGhvdG8=']);fixture.detectChanges();
    component.requestClose();expect(component.discard()).toBe(true);component.keepEditing();fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.remove-photo')!.click();expect(component.photos()).toEqual([]);expect(component.canSend()).toBe(false);fixture.destroy();
  });
  it('keeps photo attachments after failure, reuses their retry ID, and changes it when photos change',()=>{
    send.mockReturnValue(throwError(()=>new Error('offline')));const {fixture,component}=setup();component.draft='Photo enquiry';
    component.photos.set(['data:image/png;base64,b25l']);component.send();const first=send.mock.calls[0];
    component.send();expect(send.mock.calls[1]).toEqual(first);expect(component.photos()).toHaveLength(1);
    component.photos.set(['data:image/png;base64,dHdv']);component.send();expect(send.mock.calls[2][2]).not.toBe(first[2]);fixture.destroy();
  });
  it('enforces the backend message limit including context and restores underlying scroll locking',()=>{
    document.body.style.overflow='hidden';const {fixture,component}=setup();component.draft='x'.repeat(5000);expect(component.canSend()).toBe(false);component.draft='x'.repeat(component.maxLength());expect(component.canSend()).toBe(true);component.send();expect(send.mock.calls[0][1].length).toBe(5000);fixture.destroy();expect(document.body.style.overflow).toBe('hidden');
  });
});
