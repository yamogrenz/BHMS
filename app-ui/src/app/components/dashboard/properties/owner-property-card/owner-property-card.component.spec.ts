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
 it('shows pending owners when room creation becomes available',()=>{
  const fixture=create({status:'pending'}),root=fixture.nativeElement as HTMLElement,opened=vi.fn();
  fixture.componentInstance.opened.subscribe(opened);
  expect(root.textContent).toContain('Add rooms after an admin approves this property.');
  expect(root.querySelector('.manage-rooms-button, .manage-rooms-menu-item')).toBeNull();
  root.querySelector<HTMLButtonElement>('.owner-property-primary')!.click();
  expect(opened).toHaveBeenCalledWith(expect.objectContaining({property:expect.objectContaining({id:7})}));
  fixture.destroy();
 });
 it('lets owners manage rooms for approved properties even with expired or missing permits',()=>{
  for (const permit_status of ['expired','needs_verification']) {
   const fixture=create({permit_status}),root=fixture.nativeElement as HTMLElement,rooms=vi.fn();
   fixture.componentInstance.roomsRequested.subscribe(rooms);
   root.querySelector<HTMLButtonElement>('.manage-rooms-button')!.click();
   expect(rooms).toHaveBeenCalledOnce();
   expect(root.textContent).not.toContain('permit');
   fixture.destroy();
  }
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
