import {TestBed} from '@angular/core/testing';
import {OwnerPropertyCardComponent} from './owner-property-card.component';
import {Property} from '../property';

describe('Owner property next actions',()=>{
 const nativeShow=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),nativeClose=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
 const base:Property={id:7,name:'Cozy House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved',permit_workflow_enabled:true,permit_status:'needs_verification'};
 beforeEach(()=>{
  TestBed.configureTestingModule({imports:[OwnerPropertyCardComponent]});
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
 });
 afterEach(()=>{vi.restoreAllMocks();if(nativeShow)Object.defineProperty(HTMLDialogElement.prototype,'showModal',nativeShow);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(nativeClose)Object.defineProperty(HTMLDialogElement.prototype,'close',nativeClose);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');});
 const create=(changes:Partial<Property>={})=>{
  const fixture=TestBed.createComponent(OwnerPropertyCardComponent);fixture.componentRef.setInput('property',{...base,...changes});fixture.componentRef.setInput('roomCount',3);fixture.detectChanges();return fixture;
 };
 for(const [changes,label,upload] of [
  [{},'Upload permit',true],
  [{permit_status:'expired'},'Upload permit',true],
  [{permit_correction_needed:true},'Fix permit',true],
  [{permit_correction_needed:true,permit_renewal_pending:true},'View submission',false],
  [{permit_status:'expiring'},'Renew permit',true],
 ] as const)it(`offers ${label} as the one primary action`,()=>{
  const fixture=create(changes),component=fixture.componentInstance,root=fixture.nativeElement as HTMLElement,opened=vi.fn();component.opened.subscribe(opened);
  const primary=root.querySelector<HTMLButtonElement>('.owner-property-primary')!;
  expect(primary.textContent?.trim()).toBe(label);expect(root.querySelectorAll('.owner-property-card-actions button')).toHaveLength(2);
  expect(root.querySelector('.owner-property-card-actions')?.textContent).not.toContain('Delete');
  primary.click();expect(opened).toHaveBeenCalledWith(expect.objectContaining({property:expect.objectContaining({id:7}),uploadPermit:upload}));fixture.destroy();
 });
 it('keeps Manage rooms primary when approved and the permit is valid',()=>{
  const fixture=create({permit_status:'valid',permit_can_accept_new_requests:true}),root=fixture.nativeElement as HTMLElement,rooms=vi.fn();fixture.componentInstance.roomsRequested.subscribe(rooms);
  root.querySelector<HTMLButtonElement>('.manage-rooms-button')!.click();expect(rooms).toHaveBeenCalledOnce();expect(root.querySelector('.owner-property-next-note')).toBeNull();expect(root.querySelector('.manage-rooms-menu-item')).toBeNull();fixture.destroy();
 });
 it('does not say a property is hidden when a pending renewal still has current coverage',()=>{
  const fixture=create({permit_renewal_pending:true,permit_status:'valid',permit_can_accept_new_requests:true}),root=fixture.nativeElement as HTMLElement;
  expect(root.querySelector('.owner-property-permit')?.textContent).toBe('Permit under review');expect(root.querySelector('.owner-property-next-note')).toBeNull();expect(root.querySelector('.manage-rooms-menu-item')).not.toBeNull();fixture.destroy();
 });
 it('puts edit and deletion in an accessible menu and restores the opener before emitting',async()=>{
  const fixture=create(),root=fixture.nativeElement as HTMLElement,component=fixture.componentInstance,deleted=vi.fn();document.body.appendChild(root);
  component.deleteRequested.subscribe(()=>deleted(document.activeElement));
  const more=root.querySelector<HTMLButtonElement>('.owner-property-more')!;more.click();fixture.detectChanges();await fixture.whenStable();
  expect(root.querySelector('dialog')?.open).toBe(true);expect(more.getAttribute('aria-expanded')).toBe('true');
  root.querySelector<HTMLButtonElement>('.owner-property-delete')!.click();fixture.detectChanges();expect(deleted).toHaveBeenCalledWith(more);expect(root.querySelector('dialog')?.open).toBe(false);fixture.destroy();
 });
 it('shows Reactivate for an owner-paused property without altering admin approval',()=>{
  const fixture=create({owner_deactivated:true,permit_status:'valid'}),root=fixture.nativeElement as HTMLElement,action=vi.fn();fixture.componentInstance.availabilityRequested.subscribe(action);
  expect(root.querySelector('.owner-property-primary')?.textContent?.trim()).toBe('Reactivate property');root.querySelector<HTMLButtonElement>('.owner-property-primary')!.click();expect(action).toHaveBeenCalledOnce();expect(fixture.componentInstance.property().status).toBe('approved');fixture.destroy();
 });
 it('Escape closes only the actions menu without selecting an action',async()=>{
  const fixture=create(),root=fixture.nativeElement as HTMLElement;document.body.appendChild(root);const selected=vi.fn();fixture.componentInstance.opened.subscribe(selected);
  const more=root.querySelector<HTMLButtonElement>('.owner-property-more')!;more.click();fixture.detectChanges();await fixture.whenStable();
  const event=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}),outer=vi.fn();root.addEventListener('keydown',outer);
  root.querySelector('dialog')!.dispatchEvent(event);fixture.detectChanges();expect(root.querySelector('dialog')!.open).toBe(false);expect(selected).not.toHaveBeenCalled();expect(outer).not.toHaveBeenCalled();expect(document.activeElement).toBe(more);fixture.destroy();
 });
});
