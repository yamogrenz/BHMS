import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TenantBookingsComponent } from './tenant-bookings.component';

describe('Tenant booking history and actions', () => {
  let fixture: ComponentFixture<TenantBookingsComponent>, component: TenantBookingsComponent, http: HttpTestingController;
  const booking = { id:1,booking_reference:'BK-1791604467145-LONG',boarding_house_name:'Greenview Residences',room_number:'r7',room_type:'bedspace',room_thumbnail:'/uploads/room.jpg',owner_id:7,move_in_date:'2026-10-14',move_out_date:null,monthly_rate:2009,deposit_amount:500,number_of_occupants:1,length_of_stay_months:6,status:'pending',notes:'Please provide a desk.' };
  beforeEach(async()=>{
    TestBed.configureTestingModule({imports:[TenantBookingsComponent],providers:[provideHttpClient(),provideHttpClientTesting()]});
    fixture=TestBed.createComponent(TenantBookingsComponent);component=fixture.componentInstance;fixture.componentRef.setInput('bookings',[booking,{...booking,id:2,status:'confirmed'},{...booking,id:3,status:'completed'}]);fixture.componentRef.setInput('token','tenant-token');
    http=TestBed.inject(HttpTestingController);await fixture.whenStable();
  });
  afterEach(()=>http.verify());
  it('shows the room gallery when a booking is opened and hides it in cancellation confirmation', async () => {
    fixture.componentRef.setInput('bookings',[{...booking,room_image_urls:['https://images.example.test/a.jpg','https://images.example.test/b.jpg']}]); await fixture.whenStable();
    component.open(component.records()[0]); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.tenant-booking-dialog .room-photo-stage img').getAttribute('src')).toContain('/a.jpg');
    component.requestCancel(); await fixture.whenStable(); expect(fixture.nativeElement.querySelector('.room-photo-gallery')).toBeNull();
  });
  it('places select-all in the column header immediately beside Property / room', () => {
    const header = fixture.nativeElement.querySelector('.tenant-booking-table-heading') as HTMLElement;
    expect(header.querySelector('.tenant-booking-select-all')).not.toBeNull();
    expect(header.firstElementChild?.nextElementSibling?.textContent).toBe('Property / room');
    expect(header.hasAttribute('aria-hidden')).toBe(false);
    expect(fixture.nativeElement.querySelector('.tenant-booking-selection')).toBeNull();
    header.querySelector<HTMLInputElement>('input')!.click(); expect(component.checkedPending().map(record=>record.id)).toEqual([1]); expect(component.selected()).toBeNull();
  });
  it('directs tenants with no bookings to the sidebar without adding a duplicate browse button', async () => {
    fixture.componentRef.setInput('bookings', []); await fixture.whenStable();
    const empty = fixture.nativeElement.querySelector('.tenant-booking-empty') as HTMLElement;
    expect(empty.textContent).toContain('Browse rooms in the sidebar'); expect(empty.querySelector('button')).toBeNull();
  });
  it('shows all booking states with the room highlighted above the property and reference',()=>{
    const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.tenant-booking-row')).toHaveLength(3);
    expect(root.querySelector('.tenant-booking-property')?.textContent).toContain('Greenview Residences');expect(root.querySelector('.tenant-booking-property')?.textContent).toContain('Room r7');expect(root.querySelector('.tenant-booking-reference')?.textContent).toContain(booking.booking_reference);
    const title = root.querySelector('.tenant-room-link')!; expect(title.textContent).toContain('Room r7'); expect(title.textContent).toContain('Bedspace'); expect(title.nextElementSibling?.classList.contains('tenant-property-name')).toBe(true); expect(title.nextElementSibling?.textContent).toBe('Greenview Residences');
    expect(root.querySelector('.tenant-booking-thumbnail img')?.getAttribute('src')).toContain('/uploads/room.jpg');expect(root.querySelector('.tenant-booking-timeline')?.textContent).toContain('6 months');
    expect(root.querySelectorAll('.tenant-booking-actions .tenant-danger')).toHaveLength(1);expect(root.querySelectorAll('.tenant-booking-actions .tenant-message')).toHaveLength(2);
  });
  it('preserves actual listing names, formats legacy labels, and does not invent missing data',()=>{
    expect(component.propertyName(booking)).toBe('Greenview Residences');expect(component.propertyName({...booking,boarding_house_name:'prop_owner2'})).toBe('Prop Owner2');expect(component.propertyName({...booking,boarding_house_name:''})).toBe('Property not recorded');
    expect(component.roomName({...booking,room_number:'Room 101'})).toBe('Room 101');expect(component.duration({...booking,length_of_stay_months:null})).toBe('Open ended');expect(component.duration({...booking,length_of_stay_months:null,move_out_date:'2027-01-01'})).toBe('Fixed term');
  });
  it('falls back to a neutral room icon for missing, unsafe or failed images',async()=>{
    for(const value of ['javascript:alert(1)','data:image/svg+xml,unsafe','bad'])expect(component.thumbnail({...booking,room_thumbnail:value})).toBeNull();
    component.imageFailed(booking);await fixture.whenStable();expect(fixture.nativeElement.querySelector('.tenant-booking-thumbnail img')).toBeNull();expect(fixture.nativeElement.querySelector('.tenant-booking-thumbnail svg')).not.toBeNull();
  });
  it('searches property, room and full reference and filters every status',()=>{
    for(const text of ['GREENVIEW','r7','BK-1791604467145-LONG']){component.search.set(text);expect(component.filtered()).toHaveLength(3);}component.status.set('confirmed');expect(component.filtered().map(record=>record.id)).toEqual([2]);component.search.set('no match');expect(component.filtered()).toHaveLength(0);
  });
  it('displays all booking facts and preserves notes in a compact accessible dialog',async()=>{
    component.open(booking);await fixture.whenStable();const dialog=fixture.nativeElement.querySelector('[role="dialog"]');expect(dialog.getAttribute('aria-labelledby')).toBe('tenant-booking-detail-title');
    for(const text of ['Room r7','2,009.00','500.00','6 months','Please provide a desk.',booking.booking_reference])expect(dialog.textContent).toContain(text);
    expect(fixture.nativeElement.querySelector('.tenant-bookings-card').hasAttribute('inert')).toBe(true);expect(document.activeElement?.classList.contains('tenant-booking-close')).toBe(true);
  });
  it('requires confirmation and never writes when Keep request is pressed',async()=>{
    component.open(booking,undefined,true);await fixture.whenStable();expect(fixture.nativeElement.querySelector('.tenant-cancel-warning').textContent).toContain('Cancel this booking request?');expect(http.match(()=>true)).toHaveLength(0);
    component.keep();component.confirmCancel();expect(http.match(()=>true)).toHaveLength(0);expect(component.confirming()).toBe(false);
  });
  it('cancels a pending request once with explicit approval and retains history despite stale polling',()=>{
    const changed=vi.fn();component.changed.subscribe(changed);component.open(booking,undefined,true);component.confirmCancel();component.confirmCancel();component.close();expect(component.selected()).not.toBeNull();
    const request=http.expectOne('http://localhost:5000/api/bookings/1/cancel');expect(request.request.method).toBe('POST');expect(request.request.body).toEqual({confirmCancellation:true});expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');request.flush({...booking,status:'cancelled'});
    expect(component.records()).toHaveLength(3);expect(component.records()[0].status).toBe('cancelled');expect(component.selected()).toBeNull();expect(changed).toHaveBeenCalledOnce();
    fixture.componentRef.setInput('bookings',[{...booking}]);expect(component.records()[0].status).toBe('cancelled');
  });
  it('does not offer cancellation for accepted, completed or already cancelled requests',()=>{
    for(const status of ['confirmed','checked_in','completed','cancelled','rejected']){component.open({...booking,status},undefined,true);component.confirmCancel();expect(http.match(()=>true)).toHaveLength(0);}
  });
  it('keeps server errors visible and asks for refreshed booking status on a conflict',async()=>{
    const changed=vi.fn();component.changed.subscribe(changed);component.open(booking,undefined,true);component.confirmCancel();http.expectOne('http://localhost:5000/api/bookings/1/cancel').flush({message:'Only pending requests can be cancelled.'},{status:409,statusText:'Conflict'});await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Only pending');expect(component.saving()).toBe(false);expect(component.confirming()).toBe(true);expect(changed).toHaveBeenCalledOnce();
  });
  it('shows only the real linked lease and keeps original dates and agreement notes',async()=>{
    fixture.componentRef.setInput('leases',[{id:9,booking_id:2,room_number:'r7',boarding_house_name:'Greenview Residences',start_date:'2026-10-14',monthly_rate:2009,status:'ended',end_date:'2027-04-14',notes:'Original agreement notes.'}]);component.open({...booking,id:2,status:'confirmed'});component.showLease();await fixture.whenStable();
    expect(component.leaseMode()).toBe(true);expect(fixture.nativeElement.querySelector('.tenant-booking-dialog').textContent).toContain('Original agreement notes.');component.open(booking);expect(component.selectedLease()).toBeUndefined();
  });
  it('messages the saved property owner rather than a guessed or tenant account',()=>{
    const message=vi.fn();component.messageRequested.subscribe(message);component.message(booking);expect(message).toHaveBeenCalledWith({ownerId:7,context:booking.boarding_house_name+' · Room '+booking.room_number});component.message({...booking,owner_id:undefined});expect(message).toHaveBeenCalledOnce();
  });
  it('ignores late cancellation responses after a session change',async()=>{
    const changed=vi.fn();component.changed.subscribe(changed);component.open(booking,undefined,true);component.confirmCancel();const request=http.expectOne('http://localhost:5000/api/bookings/1/cancel');fixture.componentRef.setInput('token','new-session');await fixture.whenStable();request.flush({...booking,status:'cancelled'});expect(changed).not.toHaveBeenCalled();expect(component.records()[0].status).toBe('pending');expect(component.selected()).toBeNull();
  });
  it('Escape first cancels the confirmation, then closes details without a write',()=>{
    component.open(booking,undefined,true);component.onKey(new KeyboardEvent('keydown',{key:'Escape'}));expect(component.confirming()).toBe(false);expect(component.selected()).not.toBeNull();component.onKey(new KeyboardEvent('keydown',{key:'Escape'}));expect(component.selected()).toBeNull();expect(http.match(()=>true)).toHaveLength(0);
  });
  it('opens every record from its background or keyboard without a View details button', async () => {
    const rows = [...fixture.nativeElement.querySelectorAll('.tenant-booking-row')] as HTMLElement[];
    expect(rows.every(row => !row.querySelector('.tenant-booking-actions')?.textContent?.includes('View details'))).toBe(true);
    for (let index = 0; index < rows.length; index++) {
      rows[index].querySelector<HTMLElement>('.tenant-booking-timeline')!.click(); expect(component.selectedId()).toBe(index+1); component.close();
      rows[index].dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); expect(component.selectedId()).toBe(index+1); component.close();
    }
    await fixture.whenStable();
    rows[0].querySelector<HTMLInputElement>('input')!.click(); expect(component.checkedPending()).toHaveLength(1); expect(component.selected()).toBeNull();
    rows[1].querySelector<HTMLButtonElement>('.tenant-message')!.click(); expect(component.selected()).toBeNull();
  });
  it('selects only pending visible requests, clears on filters and prunes changed statuses', async () => {
    component.toggleAll(); expect(component.checkedPending().map(row=>row.id)).toEqual([1]); expect(component.allChecked()).toBe(true);
    component.toggle({...booking,id:2,status:'confirmed'}); expect(component.checkedIds().has(2)).toBe(false);
    component.toggleAll(); expect(component.checkedPending()).toHaveLength(0);
    component.toggle(booking); component.status.set('pending'); await fixture.whenStable(); expect(component.checkedPending()).toHaveLength(0);
    component.toggle(booking); fixture.componentRef.setInput('bookings',[{...booking,status:'confirmed'}]); await fixture.whenStable(); expect(component.checkedIds().size).toBe(0);
  });
  it('bounds select-all to 100 requests and leaves other matching records unselected', async () => {
    fixture.componentRef.setInput('bookings',Array.from({length:102},(_,index)=>({...booking,id:index+1}))); await fixture.whenStable();
    component.toggleAll(); expect(component.checkedIds().size).toBe(100); component.toggle({...booking,id:101}); expect(component.checkedIds().size).toBe(100);
    component.toggleAll(); expect(component.checkedIds().size).toBe(0);
  });
  it('requires bulk confirmation and cancels only its frozen selection with at most three requests in flight', async () => {
    fixture.componentRef.setInput('bookings',Array.from({length:5},(_,index)=>({...booking,id:index+1}))); await fixture.whenStable();
    component.toggleAll(); component.requestBulkCancel(); expect(component.bulkIds()).toEqual([1,2,3,4,5]); expect(http.match(()=>true)).toHaveLength(0);
    component.closeBulk(); component.confirmBulkCancel(); http.expectNone(()=>true);
    component.requestBulkCancel(); component.confirmBulkCancel(); component.confirmBulkCancel(); component.closeBulk(); expect(component.bulkIds()).toHaveLength(5);
    const first = http.match(()=>true); expect(first).toHaveLength(3);
    expect(first.every(req=>req.request.headers.get('Authorization')==='Bearer tenant-token' && req.request.body.confirmCancellation===true)).toBe(true);
    first[0].flush({...booking,status:'cancelled'}); const fourth = http.expectOne('http://localhost:5000/api/bookings/4/cancel');
    first[1].flush({...booking,status:'cancelled'}); const fifth = http.expectOne('http://localhost:5000/api/bookings/5/cancel');
    first[2].flush({...booking,status:'cancelled'}); fourth.flush({}); fifth.flush({});
    expect(component.bulkIds()).toHaveLength(0); expect(component.records().every(row=>row.status==='cancelled')).toBe(true); expect(component.success()).toContain('5 booking requests cancelled');
    await fixture.whenStable(); expect(document.activeElement?.classList.contains('tenant-booking-records')).toBe(true);
  });
  it('reports partial failures truthfully and retries only failed requests', async () => {
    fixture.componentRef.setInput('bookings',[booking,{...booking,id:4}]); await fixture.whenStable(); component.toggleAll(); component.requestBulkCancel();
    const changed=vi.fn(); component.changed.subscribe(changed); component.confirmBulkCancel();
    http.expectOne('http://localhost:5000/api/bookings/1/cancel').flush({});
    http.expectOne('http://localhost:5000/api/bookings/4/cancel').flush({message:'This request has a lease to resolve.'},{status:409,statusText:'Conflict'});
    expect(component.records().find(row=>row.id===1)?.status).toBe('cancelled'); expect(component.records().find(row=>row.id===4)?.status).toBe('pending');
    expect(component.bulkIds()).toEqual([4]); expect(component.bulkResult()).toContain('1 booking request cancelled'); expect(component.bulkErrors()[0].message).toContain('lease'); expect(changed).toHaveBeenCalledOnce();
    component.confirmBulkCancel(); http.expectNone('http://localhost:5000/api/bookings/1/cancel'); http.expectOne('http://localhost:5000/api/bookings/4/cancel').flush({}); expect(component.bulkIds()).toHaveLength(0);
  });
  it('stops queued bulk requests and ignores in-flight responses after a session change', async () => {
    fixture.componentRef.setInput('bookings',Array.from({length:5},(_,index)=>({...booking,id:index+1}))); await fixture.whenStable();
    component.toggleAll(); component.requestBulkCancel(); component.confirmBulkCancel(); const requests=http.match(()=>true); expect(requests).toHaveLength(3);
    const changed=vi.fn(); component.changed.subscribe(changed); fixture.componentRef.setInput('token','new-account'); await fixture.whenStable();
    for (const request of requests) request.flush({}); http.expectNone(()=>true); expect(changed).not.toHaveBeenCalled(); expect(component.records().every(row=>row.status==='pending')).toBe(true);
  });
  it('offers deletion only on final unlinked bookings, in rows and full details',async()=>{
    fixture.componentRef.setInput('bookings',[{...booking,status:'cancelled'},{...booking,id:2,status:'rejected'},{...booking,id:3,status:'confirmed'},{...booking,id:4,status:'pending'}]);await fixture.whenStable();
    expect(fixture.nativeElement.querySelectorAll('.tenant-booking-actions .tenant-delete-booking')).toHaveLength(2);
    component.open(component.records()[0]);await fixture.whenStable();expect(fixture.nativeElement.querySelector('.tenant-booking-dialog footer .tenant-delete-booking')).not.toBeNull();
    fixture.componentRef.setInput('leases',[{id:7,booking_id:1,room_number:'101',boarding_house_name:'Main',start_date:'2026-10-01',monthly_rate:2009,status:'cancelled'}]);await fixture.whenStable();
    expect(component.canDelete(component.records()[0])).toBe(false);
  });
  it('requires confirmation, scopes deletion to the reviewed final status, and hides deleted rows despite stale polling',async()=>{
    fixture.componentRef.setInput('bookings',[{...booking,status:'cancelled'},{...booking,id:2,status:'rejected'}]);await fixture.whenStable();
    const changed=vi.fn();component.changed.subscribe(changed);component.requestDelete([component.records()[0]]);await fixture.whenStable();
    expect(http.match(()=>true)).toHaveLength(0);expect(document.activeElement?.classList.contains('tenant-delete-keep')).toBe(true);
    expect(fixture.nativeElement.querySelector('.tenant-delete-dialog').textContent).toContain('can’t be undone');
    component.confirmDelete();component.confirmDelete();component.closeDelete();
    const request=http.expectOne('http://localhost:5000/api/bookings/mine/deletions');expect(request.request.body).toEqual({confirmDeletion:true,bookings:[{id:1,expectedStatus:'cancelled'}]});
    expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');request.flush({deletedIds:[1]});await fixture.whenStable();
    expect(component.records().map(row=>row.id)).toEqual([2]);expect(component.success()).toContain('permanently deleted');expect(changed).toHaveBeenCalledOnce();expect(component.deletion()).toEqual([]);
    fixture.componentRef.setInput('bookings',[{...booking,status:'cancelled'},{...booking,id:2,status:'rejected'}]);expect(component.records().map(row=>row.id)).toEqual([2]);
  });
  it('separates cancellation and deletion in a mixed bulk selection and never deletes pending requests',async()=>{
    fixture.componentRef.setInput('bookings',[booking,{...booking,id:2,status:'cancelled'},{...booking,id:3,status:'rejected'},{...booking,id:4,status:'confirmed'}]);await fixture.whenStable();component.toggleAll();
    expect(component.checkedPending().map(row=>row.id)).toEqual([1]);expect(component.checkedDeletable().map(row=>row.id)).toEqual([2,3]);
    component.requestDelete(component.checkedDeletable());component.confirmDelete();const request=http.expectOne('http://localhost:5000/api/bookings/mine/deletions');
    expect(request.request.body.bookings).toEqual([{id:2,expectedStatus:'cancelled'},{id:3,expectedStatus:'rejected'}]);request.flush({deletedIds:[2,3]});
    expect(component.records().map(row=>row.id)).toEqual([1,4]);
  });
  it('keeps a protected deletion error visible and refreshes the source records',async()=>{
    fixture.componentRef.setInput('bookings',[{...booking,status:'cancelled'}]);await fixture.whenStable();const changed=vi.fn();component.changed.subscribe(changed);
    component.requestDelete(component.records());component.confirmDelete();http.expectOne('http://localhost:5000/api/bookings/mine/deletions').flush({message:'Lease or payment history is protected.'},{status:409,statusText:'Conflict'});await fixture.whenStable();
    expect(component.records()).toHaveLength(1);expect(component.deleteError()).toContain('protected');expect(component.deletion()).toHaveLength(1);expect(changed).toHaveBeenCalledOnce();
  });
  it('ignores deletion responses after account changes',async()=>{
    fixture.componentRef.setInput('bookings',[{...booking,status:'cancelled'}]);await fixture.whenStable();component.requestDelete(component.records());component.confirmDelete();const request=http.expectOne('http://localhost:5000/api/bookings/mine/deletions');
    fixture.componentRef.setInput('token','different-session');await fixture.whenStable();const changed=vi.fn();component.changed.subscribe(changed);request.flush({deletedIds:[1]});expect(component.records()).toHaveLength(1);expect(changed).not.toHaveBeenCalled();
  });
});
