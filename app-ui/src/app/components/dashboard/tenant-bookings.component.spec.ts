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
  it('directs tenants with no bookings to the sidebar without adding a duplicate browse button', async () => {
    fixture.componentRef.setInput('bookings', []); await fixture.whenStable();
    const empty = fixture.nativeElement.querySelector('.tenant-booking-empty') as HTMLElement;
    expect(empty.textContent).toContain('Browse rooms in the sidebar'); expect(empty.querySelector('button')).toBeNull();
  });
  it('shows all booking states with property-first hierarchy, room preview and secondary reference',()=>{
    const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.tenant-booking-row')).toHaveLength(3);
    expect(root.querySelector('.tenant-booking-property')?.textContent).toContain('Greenview Residences');expect(root.querySelector('.tenant-booking-property')?.textContent).toContain('Room r7');expect(root.querySelector('.tenant-booking-reference')?.textContent).toContain(booking.booking_reference);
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
    const message=vi.fn();component.messageRequested.subscribe(message);component.message(booking);expect(message).toHaveBeenCalledWith(7);component.message({...booking,owner_id:undefined});expect(message).toHaveBeenCalledOnce();
  });
  it('ignores late cancellation responses after a session change',async()=>{
    const changed=vi.fn();component.changed.subscribe(changed);component.open(booking,undefined,true);component.confirmCancel();const request=http.expectOne('http://localhost:5000/api/bookings/1/cancel');fixture.componentRef.setInput('token','new-session');await fixture.whenStable();request.flush({...booking,status:'cancelled'});expect(changed).not.toHaveBeenCalled();expect(component.records()[0].status).toBe('pending');expect(component.selected()).toBeNull();
  });
  it('Escape first cancels the confirmation, then closes details without a write',()=>{
    component.open(booking,undefined,true);component.onKey(new KeyboardEvent('keydown',{key:'Escape'}));expect(component.confirming()).toBe(false);expect(component.selected()).not.toBeNull();component.onKey(new KeyboardEvent('keydown',{key:'Escape'}));expect(component.selected()).toBeNull();expect(http.match(()=>true)).toHaveLength(0);
  });
});
