import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner room details',() => {
  const room = { id:10,boarding_house_id:1,boarding_house_name:'Cozy House',room_number:'101',room_type:'single',monthly_rate:1500,capacity:2,available_slots:1,leased_occupants:1,status:'available',description:'Furnished room.\nA complete description with all important room information.',image_urls:['/uploads/one.jpg','/uploads/two.jpg'] };
  beforeEach(() => {
    vi.useFakeTimers(); TestBed.configureTestingModule({ imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{ queryParamMap:of(convertToParamMap({ tab:'rooms' })) } },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('') } }] });
  });
  beforeEach(async () => { await TestBed.compileComponents(); });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); });
  const create = () => {
    const fixture = TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user',{ id:1,role:'owner',full_name:'Owner',email:'owner@example.com' }); fixture.detectChanges(); fixture.componentInstance.rooms.set([room]); fixture.detectChanges(); return fixture;
  };
  it('opens a labelled dialog with every room fact, full description and contained content region',() => {
    const fixture = create(),root = fixture.nativeElement as HTMLElement; root.querySelector<HTMLElement>('.owner-room-card')!.click(); fixture.detectChanges(); vi.runOnlyPendingTimers();
    const dialog = root.querySelector('.owner-room-details')!; expect(dialog.getAttribute('role')).toBe('dialog'); expect(dialog.getAttribute('aria-labelledby')).toBe('room-details-title'); expect(dialog.textContent).toContain('101 · Single'); expect(dialog.textContent).toContain('Cozy House'); expect(dialog.textContent).toContain('1,500'); expect(dialog.textContent).toContain('1 / 2'); expect(dialog.textContent).toContain('Available'); expect(dialog.textContent).toContain(room.description); expect(dialog.querySelector('.room-detail-content')?.getAttribute('role')).toBe('region'); expect(root.querySelector('.app-shell')?.hasAttribute('inert')).toBe(true); fixture.destroy();
  });
  it('cycles all photos without losing room information',() => {
    const fixture = create(),dashboard = fixture.componentInstance; dashboard.viewRoom(room); fixture.detectChanges(); const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.room-gallery .next')!.click(); fixture.detectChanges(); expect(dashboard.roomPhotoIndex()).toBe(1); expect(root.querySelector('.room-gallery img')?.getAttribute('src')).toContain('two.jpg'); root.querySelector<HTMLButtonElement>('.room-gallery .next')!.click(); fixture.detectChanges(); expect(dashboard.roomPhotoIndex()).toBe(0); fixture.destroy();
  });
  it('shows all five transient room photos with previous and next controls',()=>{
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement;
    dashboard.viewRoom({...room,room_type:'transient',image_urls:Array.from({length:5},(_,i)=>'/uploads/photo-'+i+'.jpg')});fixture.detectChanges();
    for(let i=0;i<5;i++){
      expect(root.querySelector('.room-gallery img')?.getAttribute('src')).toContain('photo-'+i+'.jpg');expect(root.querySelector('.gallery-counter')?.textContent?.trim()).toBe((i+1)+' / 5');
      root.querySelector<HTMLButtonElement>('.room-gallery .next')!.click();fixture.detectChanges();
    }
    expect(dashboard.roomPhotoIndex()).toBe(0);root.querySelector<HTMLButtonElement>('.room-gallery .previous')!.click();fixture.detectChanges();expect(dashboard.roomPhotoIndex()).toBe(4);fixture.destroy();
  });
  it('keeps the owner card and open details in sync when lease occupancy refreshes',() => {
    const fixture = create(),dashboard = fixture.componentInstance,root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.owner-room-card .room-capacity-value')?.textContent).toContain('1 / 2');
    dashboard.viewRoom(room); fixture.detectChanges();
    dashboard['setData']('rooms',[{ ...room,available_slots:0,leased_occupants:2 }]); fixture.detectChanges();
    expect(root.querySelector('.owner-room-card .room-capacity-value')?.textContent).toContain('0 / 2');
    expect(root.querySelector('.owner-room-details .room-capacity-value')?.textContent).toContain('0 / 2');
    expect(root.querySelector('.owner-room-details .room-capacity-caption')?.textContent).toBe('0 slots available');
    expect(root.querySelector('.owner-room-card .room-status')?.textContent).toBe('Occupied');
    expect(root.querySelector('.room-detail-status')?.textContent).toBe('Occupied');
    dashboard['setData']('rooms',[{...room,available_slots:1,leased_occupants:1}]);fixture.detectChanges();
    expect(root.querySelector('.owner-room-card .room-status')?.textContent).toBe('Available');
    expect(root.querySelector('.room-detail-status')?.textContent).toBe('Available');
    fixture.destroy();
  });
  it('collapses long descriptions, exposes an accessible toggle, and resets when reopened',()=>{
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement;
    const longRoom={...room,description:'Full room features and tenancy information.\n'.repeat(30)+'Last detail.'};
    dashboard.viewRoom(longRoom);fixture.detectChanges();
    const toggle=root.querySelector<HTMLButtonElement>('.room-description-toggle')!;
    expect(toggle.textContent).toBe('See more');expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('room-description-text');
    expect(root.querySelector('#room-description-text')?.classList.contains('room-description-collapsed')).toBe(true);
    expect(root.querySelector('#room-description-text')?.textContent).toBe(longRoom.description);
    toggle.click();fixture.detectChanges();expect(toggle.textContent).toBe('See less');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('#room-description-text')?.classList.contains('room-description-collapsed')).toBe(false);
    toggle.click();fixture.detectChanges();expect(dashboard.roomDescriptionExpanded()).toBe(false);
    toggle.click();dashboard.closeDetails();dashboard.viewRoom(longRoom);fixture.detectChanges();
    expect(root.querySelector('.room-description-toggle')?.textContent).toBe('See more');
    dashboard.viewRoom({...room,description:'A short room description.'});fixture.detectChanges();
    expect(root.querySelector('.room-description-toggle')).toBeNull();fixture.destroy();
  });
  it('also recognizes many short lines as a long description',()=>{
    const fixture=create();expect(fixture.componentInstance.roomDescriptionIsLong({...room,description:'a\nb\nc\nd\ne\nf'})).toBe(true);fixture.destroy();
  });
  it.each([
    ['available',0,'occupied'],['available',1,'available'],['available',2,'available'],
    ['maintenance',0,'maintenance'],['unavailable',0,'unavailable'],['occupied',1,'occupied'],
  ])('derives the display status for %s with %s remaining slots without overwriting the listing setting',(status,available,expected)=>{
    const fixture=create(),record={...room,status,available_slots:available};
    expect(fixture.componentInstance.roomDisplayStatus(record)).toBe(expected);expect(record.status).toBe(status);fixture.destroy();
  });
  it('provides an honest empty photo state and description fallback',() => {
    const fixture = create(); fixture.componentInstance.viewRoom({ ...room,image_urls:[],description:'' }); fixture.detectChanges(); const root = fixture.nativeElement as HTMLElement; expect(root.querySelector('.room-gallery-empty')?.textContent).toContain('No room photos'); expect(root.querySelector('.room-detail-description')?.textContent).toContain('No room description added yet.'); expect(root.querySelector('.gallery-arrow')).toBeNull(); fixture.destroy();
  });
  it('opens the existing editor and delete confirmation without issuing writes',() => {
    const fixture = create(),dashboard = fixture.componentInstance,root = fixture.nativeElement as HTMLElement;
    dashboard.viewRoom(room); fixture.detectChanges(); root.querySelector<HTMLButtonElement>('.room-detail-actions .room-edit')!.click(); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); expect(dashboard.editingRoom()?.id).toBe(room.id); dashboard.closeRoomEditor(); dashboard.viewRoom(room); fixture.detectChanges(); root.querySelector<HTMLButtonElement>('.room-detail-actions .reject')!.click(); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); expect(dashboard.roomPendingDelete()?.id).toBe(room.id); expect(TestBed.inject(HttpTestingController).match(() => true)).toHaveLength(0); fixture.destroy();
  });
  it('closes on Escape and clears the selected room when the session changes',() => {
    const fixture = create(),dashboard = fixture.componentInstance; dashboard.viewRoom(room); fixture.detectChanges(); dashboard.onNavigationEscape(); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); expect((fixture.nativeElement as HTMLElement).querySelector('.app-shell')?.hasAttribute('inert')).toBe(false);
    dashboard.viewRoom(room); fixture.componentRef.setInput('user',{ id:2,role:'owner',full_name:'Other owner',email:'other@example.com' }); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); fixture.destroy();
  });
  it('groups every editable field and photo in a labelled dialog with separate body and actions',() => {
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement;
    dashboard.updateRoom(room);fixture.detectChanges();vi.runOnlyPendingTimers();
    const editor=root.querySelector('.room-editor')!;
    expect(editor.getAttribute('role')).toBe('dialog');
    expect(editor.getAttribute('aria-labelledby')).toBe('room-editor-title');
    expect(editor.querySelector('h2')?.textContent).toContain('101');
    expect([...editor.querySelectorAll('.room-editor-field-grid [name]')].map(el=>el.getAttribute('name'))).toEqual(['editRoomNumber','editRoomType','editRoomCapacity','editRoomStatus','editRentalMode','editRoomVisibility','editRoomDescription','editRoomRate','editRoomDepositMonths']);
    expect(editor.querySelectorAll('.editable-photo-grid figure')).toHaveLength(2);
    expect(editor.querySelector('.room-editor-body')?.contains(editor.querySelector('footer'))).toBe(false);
    expect(root.querySelector('.app-shell')?.hasAttribute('inert')).toBe(true);
    expect(document.activeElement).toBe(editor.querySelector('.modal-close'));
    fixture.destroy();
  });
  it('keeps changes local until confirmation, and Escape returns to editing before closing',() => {
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement;
    dashboard.updateRoom(room);dashboard.editRoomForm.roomNumber='105';fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.room-editor [type="submit"]')!.click();fixture.detectChanges();vi.runOnlyPendingTimers();
    expect(dashboard.confirmingRoomSave()).toBe(true);
    expect(dashboard.editorDecision()).toEqual({editor:'room',action:'save'});
    dashboard.onNavigationEscape();fixture.detectChanges();vi.runOnlyPendingTimers();
    expect(dashboard.editingRoom()?.id).toBe(room.id);expect(dashboard.confirmingRoomSave()).toBe(false);
    expect(dashboard.editRoomForm.roomNumber).toBe('105');
    expect(TestBed.inject(HttpTestingController).match(()=>true)).toHaveLength(0);
    dashboard.onNavigationEscape();fixture.detectChanges();expect(dashboard.editorDecision()).toEqual({editor:'room',action:'discard'});expect(dashboard.editingRoom()).not.toBeNull();
    dashboard.confirmEditorDecision();fixture.detectChanges();expect(dashboard.editingRoom()).toBeNull();
    expect(root.querySelector('.app-shell')?.hasAttribute('inert')).toBe(false);fixture.destroy();
  });
  it('detects reservation-only changes and submits the accepted owner policy settings',()=>{
    const fixture=create(),dashboard=fixture.componentInstance,http=TestBed.inject(HttpTestingController);
    dashboard.updateRoom(room);dashboard.editReservation={fee:'500',policy:'non_refundable',hours:12,note:'Contact the owner before arrival.'};fixture.detectChanges();
    expect(dashboard.roomHasChanges()).toBe(true);expect(dashboard.editorChanges('room')).toContain('Reservation amount');
    fixture.nativeElement.querySelector('.room-editor [type="submit"]').click();fixture.detectChanges();dashboard.confirmEditorDecision();
    const update=http.expectOne('http://localhost:5000/api/rooms/10');expect(update.request.body).toMatchObject({reservationFee:'500',reservationRefundPolicy:'non_refundable',reservationHoldHours:12,reservationPolicyNote:'Contact the owner before arrival.'});
    update.flush({message:'Please refresh.'},{status:409,statusText:'Conflict'});fixture.destroy();
  });
  it('submits the existing room update only from the explicit confirmation action',() => {
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement,http=TestBed.inject(HttpTestingController);
    dashboard.updateRoom(room);dashboard.editRoomForm.monthlyRate='1800';fixture.detectChanges();
    root.querySelector<HTMLButtonElement>('.room-editor [type="submit"]')!.click();fixture.detectChanges();
    expect(http.match(()=>true)).toHaveLength(0);
    dashboard.confirmEditorDecision();
    const update=http.expectOne('http://localhost:5000/api/rooms/10');
    expect(update.request.method).toBe('PUT');
    expect(update.request.body).toEqual({roomNumber:'101',roomType:'single',rentalMode:'per_slot',description:room.description,monthlyRate:1800,depositMonths:0,capacity:2,status:'available',isPublic:true});
    update.flush({message:'Could not update room.'},{status:409,statusText:'Conflict'});
    expect(dashboard.editingRoom()?.id).toBe(room.id);expect(dashboard.editRoomForm.monthlyRate).toBe('1800');fixture.destroy();
  });

  it('shows a hidden badge and includes visibility changes in the edit review',()=>{
    const fixture=create(),dashboard=fixture.componentInstance,root=fixture.nativeElement as HTMLElement;
    dashboard.rooms.set([{...room,is_public:false}]);fixture.detectChanges();
    expect(root.querySelector('.room-visibility-badge')?.textContent?.trim()).toBe('Hidden');
    dashboard.updateRoom({...room,is_public:false});fixture.detectChanges();vi.runOnlyPendingTimers();
    expect(dashboard.editRoomForm.isPublic).toBe(false);
    const select=root.querySelector<HTMLSelectElement>('[name="editRoomVisibility"]')!;expect(select).toBeTruthy();
    dashboard.editRoomForm.isPublic=true;fixture.changeDetectorRef.markForCheck();fixture.detectChanges();
    expect(dashboard.editRoomForm.isPublic).toBe(true);expect(dashboard.editorChanges('room')).toContain('Listing visibility');
    dashboard.requestRoomSave();dashboard.confirmEditorDecision();fixture.detectChanges();
    const http=TestBed.inject(HttpTestingController),req=http.expectOne('http://localhost:5000/api/rooms/10');expect(req.request.body.isPublic).toBe(true);
    req.flush({message:'Retry'},{status:503,statusText:'Unavailable'});fixture.destroy();
  });
});
