import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { MobileSelectComponent } from './mobile-select.component';

@Component({ imports:[FormsModule,MobileSelectComponent], template:
  '<label>Payment status<select [(ngModel)]="status"><option value="all">All payments</option><option value="pending" disabled>Pending verification</option><option value="paid">Paid</option><option value="failed">Declined</option></select></label><app-mobile-select />' })
class Host { status='all'; }

describe('Mobile dropdown choices', () => {
  const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'), close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  let compact=true;
  beforeEach(() => {
    compact=true;
    vi.stubGlobal('matchMedia',vi.fn(() => ({matches:compact})));
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(() => {
    TestBed.resetTestingModule(); vi.unstubAllGlobals();
    if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  async function setup() {
    const fixture=TestBed.createComponent(Host);await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement,select=root.querySelector('select')!;
    const open=async()=>{select.click();await fixture.whenStable();};
    return {fixture,root,select,open};
  }
  it('keeps Angular form bindings and emits a single change when an enabled choice is selected',async()=>{
    const {fixture,root,select,open}=await setup(); const change=vi.fn();select.addEventListener('change',change);
    await open();expect(root.querySelector('dialog[open]')).not.toBeNull();expect(root.querySelector('h2')?.textContent).toBe('Payment status');
    root.querySelectorAll<HTMLButtonElement>('[role=option]')[2].click();await fixture.whenStable();
    expect(fixture.componentInstance.status).toBe('paid');expect(select.value).toBe('paid');expect(change).toHaveBeenCalledOnce();expect(root.querySelector('dialog[open]')).toBeNull();expect(document.activeElement).toBe(select);
  });
  it('cancels without changing the value or forwarding Escape to the underlying form',async()=>{
    const {fixture,root,select,open}=await setup();await open();const underneath=vi.fn();document.addEventListener('keydown',underneath);
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await fixture.whenStable();document.removeEventListener('keydown',underneath);
    expect(fixture.componentInstance.status).toBe('all');expect(root.querySelector('dialog[open]')).toBeNull();expect(underneath).not.toHaveBeenCalled();expect(document.activeElement).toBe(select);
  });
  it('supports arrows, typeahead and Enter while skipping disabled options',async()=>{
    const {fixture,root,open}=await setup();await open();const list=root.querySelector<HTMLElement>('[role=listbox]')!;
    const key=(value:string)=>list.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}));
    key('ArrowDown');await fixture.whenStable();expect(list.getAttribute('aria-activedescendant')).toBe('mobile-choice-2');
    key('End');await fixture.whenStable();expect(list.getAttribute('aria-activedescendant')).toBe('mobile-choice-3');
    key('p');await fixture.whenStable();expect(list.getAttribute('aria-activedescendant')).toBe('mobile-choice-2');
    key('Enter');await fixture.whenStable();expect(fixture.componentInstance.status).toBe('paid');
  });
  it('does not overwrite a value using an option index that changed during refresh',async()=>{
    const {fixture,root,select,open}=await setup();await open();select.options[2].remove();
    root.querySelectorAll<HTMLButtonElement>('[role=option]')[2].click();await fixture.whenStable();expect(fixture.componentInstance.status).toBe('all');expect(select.value).toBe('all');
  });
  it('keeps desktop native dropdowns and multiple/disabled selects unchanged',async()=>{
    const {fixture,root,select,open}=await setup();compact=false;await open();expect(root.querySelector('dialog[open]')).toBeNull();
    compact=true;select.multiple=true;await open();expect(root.querySelector('dialog[open]')).toBeNull();select.multiple=false;select.disabled=true;await open();expect(root.querySelector('dialog[open]')).toBeNull();expect(fixture.componentInstance.status).toBe('all');
  });
  it('closes when the underlying form removes its dropdown',async()=>{
    const {fixture,root,select,open}=await setup();await open();select.remove();await fixture.whenStable();expect(root.querySelector('dialog[open]')).toBeNull();
  });
  it('respects disabled option groups',async()=>{
    const {fixture,root,select,open}=await setup();const group=document.createElement('optgroup');group.label='Not available';group.disabled=true;group.append(new Option('Archived','archived'));select.append(group);
    await open();expect(root.querySelectorAll<HTMLButtonElement>('[role=option]')[4].disabled).toBe(true);root.querySelectorAll<HTMLButtonElement>('[role=option]')[4].click();await fixture.whenStable();expect(select.value).toBe('all');
  });
});
