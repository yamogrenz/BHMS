import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { KALIBO_BARANGAYS, KaliboBarangaySelectComponent } from './kalibo-barangay-select.component';

@Component({imports:[FormsModule,KaliboBarangaySelectComponent],template:`<form #form="ngForm"><app-kalibo-barangay-select name="barangay" [(ngModel)]="value" [disabled]="disabled" /><span class="valid">{{ form.valid }}</span></form>`})
class Host { value=''; disabled=false; }

describe('Kalibo barangay dropdown',()=>{
  async function setup(){const fixture=TestBed.createComponent(Host);await fixture.whenStable();return {fixture,root:fixture.nativeElement as HTMLElement,host:fixture.componentInstance};}
  it('contains exactly the 16 PSA barangays with no duplicates',()=>{
    expect(KALIBO_BARANGAYS).toHaveLength(16);expect(new Set(KALIBO_BARANGAYS).size).toBe(16);
    expect(KALIBO_BARANGAYS).toEqual(['Andagaw','Bachaw Norte','Bachaw Sur','Briones','Buswang New','Buswang Old','Caano','Estancia','Linabuan Norte','Mabilo','Mobo','Nalook','Poblacion','Pook','Tigayon','Tinigaw']);
  });
  it('opens an accessible list, saves the selected value and validates the required field',async()=>{
    const {fixture,root,host}=await setup();expect(root.querySelector('.valid')?.textContent).toBe('false');
    const trigger=root.querySelector<HTMLButtonElement>('[role=combobox]')!;trigger.click();await fixture.whenStable();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');expect(root.querySelectorAll('[role=option]')).toHaveLength(16);
    root.querySelectorAll<HTMLElement>('[role=option]')[15].click();await fixture.whenStable();
    expect(host.value).toBe('Tinigaw');expect(trigger.textContent).toContain('Tinigaw');expect(root.querySelector('.valid')?.textContent).toBe('true');expect(root.querySelector('[role=listbox]')).toBeNull();
    trigger.click();await fixture.whenStable();expect(root.querySelector('[aria-selected=true]')?.textContent).toContain('Tinigaw');fixture.destroy();
  });
  it('supports keyboard navigation, Home/End, type-ahead and Enter without submitting the form',async()=>{
    const {fixture,root,host}=await setup();const trigger=root.querySelector<HTMLButtonElement>('[role=combobox]')!,submitted=vi.fn();root.querySelector('form')!.addEventListener('submit',submitted);
    const key=async(key:string)=>{trigger.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));await fixture.whenStable();};
    await key('ArrowDown');await key('End');expect(trigger.getAttribute('aria-activedescendant')).toMatch(/option-15$/);
    await key('Home');await key('ArrowDown');await key('Enter');expect(host.value).toBe('Bachaw Norte');
    await key('t');await key('i');await key('n');await key('Enter');expect(host.value).toBe('Tinigaw');expect(submitted).not.toHaveBeenCalled();fixture.destroy();
  });
  it('closes on Escape without bubbling to the property dialog, and on Tab',async()=>{
    const {fixture,root}=await setup();const trigger=root.querySelector<HTMLButtonElement>('[role=combobox]')!,escape=vi.fn();root.addEventListener('keydown',escape);
    trigger.click();await fixture.whenStable();trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await fixture.whenStable();expect(root.querySelector('[role=listbox]')).toBeNull();expect(escape).not.toHaveBeenCalled();
    trigger.click();await fixture.whenStable();trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));await fixture.whenStable();expect(root.querySelector('[role=listbox]')).toBeNull();fixture.destroy();
  });
  it('supports model reset, disabled state and unknown values without silently choosing a barangay',async()=>{
    const {fixture,host,root}=await setup();host.value='Pook';fixture.changeDetectorRef.markForCheck();await fixture.whenStable();expect(root.querySelector('.barangay-trigger')?.textContent).toContain('Pook');
    host.disabled=true;fixture.changeDetectorRef.markForCheck();await fixture.whenStable();expect(root.querySelector<HTMLButtonElement>('.barangay-trigger')?.disabled).toBe(true);
    host.disabled=false;host.value='Unknown';fixture.changeDetectorRef.markForCheck();await fixture.whenStable();expect(root.querySelector('.valid')?.textContent).toBe('false');
    host.value='';fixture.changeDetectorRef.markForCheck();await fixture.whenStable();expect(root.querySelector('.barangay-trigger')?.textContent).toContain('Select barangay');fixture.destroy();
  });
});
