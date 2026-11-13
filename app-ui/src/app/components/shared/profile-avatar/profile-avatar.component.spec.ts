import { TestBed } from '@angular/core/testing';
import { ProfileAvatarComponent } from './profile-avatar.component';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DashboardRefreshService } from '../../../services/dashboard-refresh.service';
describe('Profile avatars and close-up viewer',()=>{
  const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZV0AAAAASUVORK5CYII=';
  let show:PropertyDescriptor|undefined,close:PropertyDescriptor|undefined;
  beforeEach(()=>{
    TestBed.configureTestingModule({imports:[ProfileAvatarComponent]});
    show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(()=>{TestBed.resetTestingModule();for(const [name,value]of [['showModal',show],['close',close]] as const){if(value)Object.defineProperty(HTMLDialogElement.prototype,name,value);else Reflect.deleteProperty(HTMLDialogElement.prototype,name);}});
  function create(withPhoto=true){const fixture=TestBed.createComponent(ProfileAvatarComponent);fixture.componentRef.setInput('name','Maria Santos');if(withPhoto)fixture.componentRef.setInput('photo',photo);fixture.detectChanges();return {fixture,component:fixture.componentInstance,root:fixture.nativeElement as HTMLElement};}
  it('uses initials when no picture is available and avoids a dead photo button',()=>{const {root}=create(false);expect(root.textContent).toContain('MS');expect(root.querySelector('button')).toBeNull();});
  it('opens a large image without activating the record, and Escape restores focus',async()=>{
    const {fixture,root}=create();const parent=document.createElement('div'),clicked=vi.fn(),escaped=vi.fn();document.body.append(parent);parent.append(root);parent.addEventListener('click',clicked);document.addEventListener('keydown',escaped);
    try{
      const opener=root.querySelector<HTMLButtonElement>('.person-avatar')!;opener.click();await fixture.whenStable();
      expect(clicked).not.toHaveBeenCalled();expect(root.querySelector('dialog[open] img')?.getAttribute('src')).toBe(photo);expect(document.activeElement).toBe(root.querySelector('.person-photo-close'));
      root.querySelector('dialog')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await fixture.whenStable();
      expect(root.querySelector('dialog')).toBeNull();expect(escaped).not.toHaveBeenCalled();expect(document.activeElement).toBe(opener);
    }finally{document.removeEventListener('keydown',escaped);parent.remove();}
  });
  it('closes with the viewer button while keeping the underlying record mounted',async()=>{const {fixture,root}=create();root.querySelector<HTMLButtonElement>('.person-avatar')!.click();await fixture.whenStable();root.querySelector<HTMLButtonElement>('.person-photo-close')!.click();await fixture.whenStable();expect(root.querySelector('dialog')).toBeNull();expect(root.querySelector('.person-avatar')).not.toBeNull();});
  it('falls back on broken photos and allows a replacement photo to display',()=>{const {fixture,root}=create();root.querySelector('img')!.dispatchEvent(new Event('error'));fixture.detectChanges();expect(root.querySelector('button')).toBeNull();expect(root.textContent).toContain('MS');fixture.componentRef.setInput('photo','https://example.test/new.webp');fixture.detectChanges();expect(root.querySelector('img')?.getAttribute('src')).toBe('https://example.test/new.webp');});
  it('rejects unsafe image URLs',()=>{const {fixture,root}=create();fixture.componentRef.setInput('photo','javascript:alert(1)');fixture.detectChanges();expect(root.querySelector('img')).toBeNull();});
});
describe('Live profile-photo updates',()=>{
  afterEach(()=>{TestBed.inject(HttpTestingController).verify();TestBed.resetTestingModule();});
  it('refreshes related record identities after profile revisions change',()=>{
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const service=TestBed.inject(DashboardRefreshService),http=TestBed.inject(HttpTestingController),refresh=vi.fn();
    service.poll('token',refresh);http.expectOne(request=>request.url.endsWith('/revision')).flush({profiles:'before'});refresh.mockClear();
    service.poll('token',refresh);http.expectOne(request=>request.url.endsWith('/revision')).flush({profiles:'after'});
    for(const key of ['bookings','visits','payments','leases','maintenance','users','properties'])expect(refresh.mock.calls[0][0].has(key)).toBe(true);
  });
});
