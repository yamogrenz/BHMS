import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { LegalDocumentPopupComponent } from './legal-document-popup.component';
import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../../services/legal-policy';

@Component({imports:[LegalDocumentPopupComponent],template:`
  <dialog class="draft"><label><input type="checkbox" />I acknowledge <a href="/privacy" target="_blank">Privacy Notice</a></label><textarea>Unsaved message</textarea><a href="/terms"><span>Terms of Use</span></a></dialog>
  <a class="external" href="https://example.test/privacy">External privacy</a><a class="download" href="/privacy" download>Download</a>
  <app-legal-document-popup />`})
class Host {}

describe('Shared privacy and terms popup',()=>{
  const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(()=>{
    TestBed.configureTestingModule({providers:[provideRouter([])]});
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');this.querySelector<HTMLElement>('[autofocus]')?.focus();}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(()=>{
    TestBed.resetTestingModule();
    for(const [key,value] of [['showModal',show],['close',close]] as const){if(value)Object.defineProperty(HTMLDialogElement.prototype,key,value);else Reflect.deleteProperty(HTMLDialogElement.prototype,key);}
  });
  async function setup(){const fixture=TestBed.createComponent(Host);await fixture.whenStable();const root=fixture.nativeElement as HTMLElement;const draft=root.querySelector<HTMLDialogElement>('.draft')!;draft.showModal();return {fixture,root,draft,privacy:root.querySelector<HTMLAnchorElement>('a[href="/privacy"]')!,terms:root.querySelector<HTMLAnchorElement>('a[href="/terms"]')!};}
  it('opens the complete privacy notice without navigating or toggling acknowledgment',async()=>{
    const {fixture,root,draft,privacy}=await setup();const address=location.href;privacy.focus();privacy.click();await fixture.whenStable();
    expect(root.querySelector('.legal-popup[open]')).not.toBeNull();expect(root.querySelector('h2')?.textContent).toBe('Privacy Notice');expect(draft.open).toBe(true);expect(root.querySelector('textarea')?.value).toBe('Unsaved message');expect(root.querySelector('input')?.checked).toBe(false);expect(location.href).toBe(address);
    const article=root.querySelector('.legal-popup article')!;for(const section of PRIVACY_SECTIONS)for(const paragraph of section.paragraphs)expect(article.textContent).toContain(paragraph);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close legal document');
    root.querySelector<HTMLButtonElement>('.legal-popup-close')!.click();await fixture.whenStable();expect(root.querySelector('.legal-popup[open]')).toBeNull();expect(document.activeElement).toBe(privacy);expect(draft.open).toBe(true);
  });
  it('handles nested link content, shows all terms, and switches documents in the same reader',async()=>{
    const {fixture,root,terms}=await setup();terms.querySelector('span')!.click();await fixture.whenStable();expect(root.querySelector('h2')?.textContent).toBe('Terms of Use');
    for(const section of TERMS_SECTIONS)for(const paragraph of section.paragraphs)expect(root.querySelector('.legal-popup article')?.textContent).toContain(paragraph);
    root.querySelector<HTMLButtonElement>('.legal-popup-tabs button')!.click();await fixture.whenStable();expect(root.querySelector('h2')?.textContent).toBe('Privacy Notice');expect(root.querySelectorAll('.legal-popup[open]').length).toBe(1);
    root.querySelector<HTMLButtonElement>('.legal-popup-footer button')!.click();await fixture.whenStable();expect(document.activeElement).toBe(terms);
  });
  it('closes only the reader on Escape and preserves the underlying dialog and draft',async()=>{
    const {fixture,root,draft,privacy}=await setup();privacy.click();await fixture.whenStable();const underneath=vi.fn();document.addEventListener('keydown',underneath);
    root.querySelector('.legal-popup-close')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await fixture.whenStable();document.removeEventListener('keydown',underneath);
    expect(underneath).not.toHaveBeenCalled();expect(draft.open).toBe(true);expect(root.querySelector('.legal-popup[open]')).toBeNull();expect(root.querySelector('input')?.checked).toBe(false);expect(document.activeElement).toBe(privacy);
  });
  it('handles native cancel and restores the original link',async()=>{
    const {fixture,root,privacy}=await setup();privacy.click();await fixture.whenStable();const event=new Event('cancel',{cancelable:true});root.querySelector('app-legal-document-popup dialog')!.dispatchEvent(event);await fixture.whenStable();expect(event.defaultPrevented).toBe(true);expect(root.querySelector('.legal-popup[open]')).toBeNull();expect(document.activeElement).toBe(privacy);
  });
  it('leaves external, download and explicitly modified clicks to their normal browser handlers',async()=>{
    const {fixture,root,privacy}=await setup();for(const [link,options] of [[root.querySelector('.external'),{}],[root.querySelector('.download'),{}],[privacy,{ctrlKey:true}],[privacy,{metaKey:true}],[privacy,{shiftKey:true}]] as const){
      const handler=vi.fn((event:Event)=>{expect(event.defaultPrevented).toBe(false);event.preventDefault();});link!.addEventListener('click',handler,{once:true});link!.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,...options}));expect(handler).toHaveBeenCalledOnce();await fixture.whenStable();expect(root.querySelector('.legal-popup[open]')).toBeNull();
    }
  });
  it('closes the reader if the app navigates away',async()=>{
    const {fixture,root,privacy}=await setup();privacy.click();await fixture.whenStable();await TestBed.inject(Router).navigateByUrl('/');await fixture.whenStable();expect(root.querySelector('.legal-popup[open]')).toBeNull();
  });
});
