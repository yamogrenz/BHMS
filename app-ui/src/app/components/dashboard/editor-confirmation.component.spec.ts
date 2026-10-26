import { TestBed } from '@angular/core/testing';
import { EditorConfirmationComponent } from './editor-confirmation.component';

describe('Prominent editor save and discard dialogs',()=>{
  const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(()=>{
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(()=>{
    if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  it.each(['save','discard'] as const)('presents a labelled %s decision with change summary and safe initial focus',async(action)=>{
    const fixture=TestBed.createComponent(EditorConfirmationComponent),root:HTMLElement=fixture.nativeElement;
    fixture.componentRef.setInput('decision',{editor:'room',action});fixture.componentRef.setInput('name','Room 103');fixture.componentRef.setInput('changes',['Monthly rate','Photos']);await fixture.whenStable();
    const confirmed=vi.fn(),cancelled=vi.fn();fixture.componentInstance.confirmed.subscribe(confirmed);fixture.componentInstance.cancelled.subscribe(cancelled);
    expect(root.querySelector('dialog[open]')).not.toBeNull();expect(root.querySelector('#editor-decision-title')?.textContent).toContain(action==='save'?'Save room changes?':'Discard your changes?');
    expect(root.querySelector('.editor-decision-summary')?.textContent).toContain('Photos');expect(document.activeElement).toBe(root.querySelector('.editor-keep-editing'));
    expect(confirmed).not.toHaveBeenCalled();root.querySelector<HTMLButtonElement>('.editor-confirm-action')!.click();expect(confirmed).toHaveBeenCalledOnce();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));expect(cancelled).toHaveBeenCalledOnce();fixture.destroy();
  });
  it('prevents closing or submitting again while saving and traps focus in the dialog',async()=>{
    const fixture=TestBed.createComponent(EditorConfirmationComponent),root:HTMLElement=fixture.nativeElement;
    fixture.componentRef.setInput('decision',{editor:'property',action:'save'});fixture.componentRef.setInput('name','House');await fixture.whenStable();
    const cancelled=vi.fn();fixture.componentInstance.cancelled.subscribe(cancelled);
    root.querySelector<HTMLButtonElement>('.editor-confirm-action')!.focus();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));expect(document.activeElement).toBe(root.querySelector('.editor-decision-close'));
    fixture.componentRef.setInput('busy',true);await fixture.whenStable();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));expect(cancelled).not.toHaveBeenCalled();
    expect([...root.querySelectorAll<HTMLButtonElement>('button')].every(button=>button.disabled)).toBe(true);expect(root.textContent).toContain('Saving…');fixture.destroy();
  });
});
