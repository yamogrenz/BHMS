import { of } from 'rxjs';
import { ReviewsApi } from '../reviews/reviews-api.service';
import { TestBed } from '@angular/core/testing';
import { BrowseRoomDetailsComponent } from './browse-room-details.component';
import { BrowseRoom } from './browse-room';

const room: BrowseRoom = {id:8,owner_id:2,room_number:'room 102',room_type:'double',monthly_rate:2000,capacity:2,available_slots:1,status:'available',boarding_house_name:'Kalibo Garden',description:'Bright room with natural light. '.repeat(50),property_rules:'Quiet hours after 10 PM.\nNo smoking.',image_urls:['https://images.example.test/a.jpg','https://images.example.test/b.jpg'],amenities:['Wi-Fi','Desk']};
describe('Compact browse room details', () => {
  const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
  const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(() => {
    if(originalShow) Object.defineProperty(HTMLDialogElement.prototype,'showModal',originalShow); else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(originalClose) Object.defineProperty(HTMLDialogElement.prototype,'close',originalClose); else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  async function setup(value=room){TestBed.configureTestingModule({providers:[{provide:ReviewsApi,useValue:{listing:()=>of({summary:{average:null,count:0},records:[],hasMore:false})}}]}); const fixture=TestBed.createComponent(BrowseRoomDetailsComponent);fixture.componentRef.setInput('room',value);await fixture.whenStable();return {fixture,component:fixture.componentInstance,root:fixture.nativeElement as HTMLElement};}
  it('shows room identity, rent, current capacity, rules and amenities without repeating Room',async()=>{
    const {fixture,root}=await setup();expect(root.querySelector('h2')?.textContent).toContain('room 102');expect(root.textContent).not.toContain('Room room');
    expect(root.querySelector('.room-capacity-value')?.textContent).toContain('1 / 2');expect(root.querySelector('.browse-detail-rent')?.textContent).toContain('2,000');
    expect(root.querySelector('.browse-property-rules')?.textContent).toContain(room.property_rules);expect(root.querySelector('.browse-room-amenities')?.textContent).toContain('Wi-Fi');fixture.destroy();
  });
  it('keeps long descriptions compact with an explicit expand/collapse control',async()=>{
    const {fixture,root}=await setup();const button=root.querySelector<HTMLButtonElement>('.browse-room-about button')!;
    expect(root.querySelector('.description-collapsed')).not.toBeNull();expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();await fixture.whenStable();expect(root.querySelector('.description-collapsed')).toBeNull();expect(button.textContent).toBe('See less');
    button.click();await fixture.whenStable();expect(root.querySelector('.description-collapsed')).not.toBeNull();fixture.destroy();
  });
  it('uses arrow-only photo controls and keeps the enlarged photo above the parent details',async()=>{
    const {fixture,root}=await setup(),closed=vi.fn();fixture.componentInstance.closed.subscribe(closed);
    expect(root.querySelector('.photo-previous')?.textContent).toBe('‹');expect(root.querySelector('.photo-next')?.textContent).toBe('›');
    root.querySelector<HTMLButtonElement>('.photo-next')!.click();await fixture.whenStable();expect(root.querySelector('.photo-count')?.textContent).toContain('2 / 2');
    root.querySelector<HTMLButtonElement>('.photo-open')!.click();await fixture.whenStable();expect(root.querySelector('dialog[open] img')?.getAttribute('src')).toBe(room.image_urls![1]);
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await fixture.whenStable();
    expect(root.querySelector('.room-photo-viewer')).toBeNull();expect(root.querySelector('.browse-room-dialog')).not.toBeNull();expect(closed).not.toHaveBeenCalled();expect(document.activeElement?.classList.contains('photo-open')).toBe(true);fixture.destroy();
  });
  it('preserves the selected photo and expanded text when polling updates the same room',async()=>{
    const {fixture,root,component}=await setup();root.querySelector<HTMLButtonElement>('.photo-next')!.click();component.expanded.set(true);await fixture.whenStable();
    fixture.componentRef.setInput('room',{...room,available_slots:0,image_urls:[...room.image_urls!]});await fixture.whenStable();
    expect(root.querySelector('.photo-count')?.textContent).toContain('2 / 2');expect(component.expanded()).toBe(true);expect(root.querySelector('.book')?.hasAttribute('disabled')).toBe(true);fixture.destroy();
  });
  it('emits the selected room for messaging, visits and booking without writing records',async()=>{
    const {fixture,root,component}=await setup(),message=vi.fn(),visit=vi.fn(),book=vi.fn();component.messageRequested.subscribe(message);component.visitRequested.subscribe(visit);component.bookRequested.subscribe(book);
    root.querySelector<HTMLButtonElement>('.detail-message')!.click();root.querySelector<HTMLButtonElement>('.detail-visit')!.click();root.querySelector<HTMLButtonElement>('.book')!.click();
    expect(message).toHaveBeenCalledWith(room);expect(visit).toHaveBeenCalledWith(room);expect(book).toHaveBeenCalledWith(room);fixture.destroy();
  });
  it('provides safe empty-photo and missing-owner states',async()=>{
    const {fixture,root}=await setup({...room,owner_id:undefined,image_urls:[],amenities:[],description:'',property_rules:''});
    expect(root.querySelector('.room-photos-empty')?.textContent).toContain('unavailable');expect(root.querySelector('.detail-message')?.hasAttribute('disabled')).toBe(true);
    expect(root.querySelector('.browse-room-about button')).toBeNull();expect(root.querySelector('.browse-property-rules')?.textContent).toContain('Please ask the owner');fixture.destroy();
  });
  it('focuses the close control, traps keyboard focus, closes with Escape, and restores body scrolling',async()=>{
    const original=document.body.style.overflow;const {fixture,root,component}=await setup(),closed=vi.fn();component.closed.subscribe(closed);
    expect(document.body.style.overflow).toBe('hidden');const first=root.querySelector<HTMLButtonElement>('.modal-close')!,last=root.querySelector<HTMLButtonElement>('.book')!;
    expect(document.activeElement).toBe(first);first.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));expect(document.activeElement).toBe(last);
    last.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));expect(document.activeElement).toBe(first);
    first.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));expect(closed).toHaveBeenCalledOnce();fixture.destroy();expect(document.body.style.overflow).toBe(original);
  });
});
