import { TestBed } from '@angular/core/testing';
import { RoomPhotosComponent, roomPhotoUrl } from './room-photos.component';

describe('Room photo previews and galleries', () => {
  const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
  const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this: HTMLDialogElement) { this.setAttribute('open',''); }});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this: HTMLDialogElement) { this.removeAttribute('open'); }});
  });
  afterEach(() => {
    if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype,'showModal',originalShowModal); else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if (originalClose) Object.defineProperty(HTMLDialogElement.prototype,'close',originalClose); else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  const photos = ['https://images.example.test/room-a.jpg','https://images.example.test/room-b.jpg'];
  async function create(preview = false) {
    const fixture = TestBed.createComponent(RoomPhotosComponent); fixture.componentRef.setInput('photos',photos); fixture.componentRef.setInput('preview',preview); fixture.componentRef.setInput('recordId',7); fixture.componentRef.setInput('label','Room 101'); await fixture.whenStable(); return fixture;
  }
  it('keeps the selected enlarged photo when clicking outside and closes only through its controls',async()=>{
    const f=await create();f.componentInstance.openAt(1,new Event('click'));await f.whenStable();
    f.nativeElement.querySelector('.room-photo-viewer').dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:-1,clientY:-1}));
    expect(f.componentInstance.enlarged()).toBe(true);expect(f.componentInstance.currentIndex()).toBe(1);
    f.nativeElement.querySelector('.photo-viewer-close').click();await f.whenStable();expect(f.componentInstance.enlarged()).toBe(false);f.destroy();
  });
  it('uses local upload URLs in development and same-origin uploads when deployed', () => {
    const local = {hostname:'localhost',origin:'http://localhost:4200'} as Location, deployed = {hostname:'bhms.example',origin:'https://bhms.example'} as Location;
    expect(roomPhotoUrl('/uploads/room.jpg',local)).toBe('http://localhost:5000/uploads/room.jpg');
    expect(roomPhotoUrl('/uploads/room.jpg',deployed)).toBe('https://bhms.example/uploads/room.jpg');
    expect(roomPhotoUrl('http://localhost:5000/uploads/room.jpg',deployed)).toBe('https://bhms.example/uploads/room.jpg');
    for (const value of ['javascript:alert(1)','data:image/svg+xml,unsafe','file:///secret','invalid','https://user:password@example.com/room.jpg',null]) expect(roomPhotoUrl(value,local)).toBeNull();
  });
  it('shows a compact decorative preview without adding buttons that block opening its record', async () => {
    const fixture = await create(true), root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('img')?.getAttribute('src')).toBe(photos[0]); expect(root.querySelector('button')).toBeNull(); expect(root.querySelector('.room-photo-gallery')).toBeNull();
  });
  it('browses all room photos with wrapping arrows and labeled photo selectors', async () => {
    const fixture = await create(), root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.room-photo-stage img')?.getAttribute('alt')).toBe('Room 101, photo 1 of 2');
    root.querySelector<HTMLButtonElement>('.photo-next')!.click(); await fixture.whenStable(); expect(root.querySelector('.room-photo-stage img')?.getAttribute('src')).toBe(photos[1]);
    root.querySelector<HTMLButtonElement>('.photo-next')!.click(); await fixture.whenStable(); expect(root.querySelector('.room-photo-stage img')?.getAttribute('src')).toBe(photos[0]);
    root.querySelector<HTMLButtonElement>('.photo-previous')!.click(); await fixture.whenStable(); expect(root.querySelector('.photo-count')?.textContent).toContain('2 / 2');
    root.querySelector<HTMLButtonElement>('[aria-label="Show room photo 1"]')!.click(); await fixture.whenStable(); expect(root.querySelector('[aria-label="Show room photo 1"]')?.getAttribute('aria-pressed')).toBe('true');
  });
  it('skips failed photos and shows a clean placeholder when none remain', async () => {
    const fixture = await create(); fixture.componentInstance.imageFailed(photos[0]); await fixture.whenStable(); expect(fixture.componentInstance.current()).toBe(photos[1]);
    fixture.componentInstance.imageFailed(photos[1]); await fixture.whenStable(); expect(fixture.nativeElement.textContent).toContain('Room photos unavailable'); expect(fixture.nativeElement.querySelector('img')).toBeNull();
    fixture.componentRef.setInput('preview',true); await fixture.whenStable(); expect(fixture.nativeElement.querySelector('svg')).not.toBeNull();
  });
  it('keeps the selected photo through polling, resets for another record, deduplicates and bounds photos', async () => {
    const fixture = await create(), gallery = fixture.componentInstance; gallery.move(1); fixture.componentRef.setInput('photos',[...photos]); await fixture.whenStable(); expect(gallery.current()).toBe(photos[1]);
    fixture.componentRef.setInput('recordId',8); await fixture.whenStable(); expect(gallery.current()).toBe(photos[0]);
    fixture.componentRef.setInput('photos',[...photos,...photos,...Array.from({length:6},(_,i)=>`https://images.example.test/${i}.jpg`)]); fixture.componentRef.setInput('fallback',photos[0]); await fixture.whenStable(); expect(gallery.urls()).toHaveLength(5);
  });
  it('uses a legacy booking thumbnail when no photo list was returned', async () => {
    const fixture = await create(); fixture.componentRef.setInput('photos',[]); fixture.componentRef.setInput('fallback',photos[0]); await fixture.whenStable(); expect(fixture.componentInstance.current()).toBe(photos[0]); expect(fixture.nativeElement.querySelector('.photo-next')).toBeNull();
  });
  it('opens a standalone property viewer at the selected photo without rendering another gallery', async () => {
    const fixture = await create(), root = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('viewerOnly',true); fixture.componentRef.setInput('kind','property'); await fixture.whenStable();
    const opener = document.createElement('button'); document.body.append(opener);
    try {
      fixture.componentInstance.openAt(1,new Event('click'),opener); await fixture.whenStable();
      expect(root.querySelector('.room-photo-gallery')).toBeNull();
      expect(root.querySelector('.room-photo-viewer')?.getAttribute('aria-label')).toContain('Larger property photos');
      expect(root.querySelector('.photo-viewer-stage img')?.getAttribute('src')).toBe(photos[1]);
      root.querySelector<HTMLButtonElement>('.photo-viewer-close')!.click(); await fixture.whenStable();
      expect(document.activeElement).toBe(opener);
    } finally {opener.remove(); fixture.destroy();}
  });
  it('allows local editor previews only when explicitly enabled, and still rejects unsafe sources', async () => {
    const fixture = await create(), gallery = fixture.componentInstance;
    const raster = 'data:image/png;base64,aGVsbG8=', blob = `blob:${window.location.origin}/local-preview`;
    fixture.componentRef.setInput('photos',[raster,blob,'data:image/svg+xml;base64,aGVsbG8=','javascript:alert(1)','blob:https://other.example/id']); await fixture.whenStable();
    expect(gallery.urls()).toEqual([]);
    fixture.componentRef.setInput('allowLocalPreviews',true); await fixture.whenStable(); expect(gallery.urls()).toEqual([raster,blob]);
    fixture.destroy();
  });
  it('opens the chosen photo in a modal viewer and restores focus when it closes', async () => {
    const fixture = await create(), root = fixture.nativeElement as HTMLElement;
    fixture.componentInstance.move(1); await fixture.whenStable(); root.querySelector<HTMLButtonElement>('.photo-open')!.click(); await fixture.whenStable();
    const viewer = root.querySelector<HTMLDialogElement>('.room-photo-viewer')!;
    expect(viewer.hasAttribute('open')).toBe(true); expect(viewer.querySelector('img')?.getAttribute('src')).toBe(photos[1]); expect(document.activeElement?.classList.contains('photo-viewer-close')).toBe(true);
    viewer.querySelector<HTMLButtonElement>('.photo-viewer-close')!.click(); await fixture.whenStable();
    expect(root.querySelector('.room-photo-viewer')).toBeNull(); expect(document.activeElement?.classList.contains('photo-open')).toBe(true);
  });
  it('keeps Escape, arrow keys and Tab inside the photo viewer without closing parent details', async () => {
    const fixture = await create(), root = fixture.nativeElement as HTMLElement, parent = vi.fn(); document.addEventListener('keydown',parent);
    try {
      root.querySelector<HTMLButtonElement>('.photo-open')!.click(); await fixture.whenStable();
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true})); await fixture.whenStable(); expect(fixture.componentInstance.current()).toBe(photos[1]);
      const buttons = [...root.querySelectorAll<HTMLButtonElement>('.room-photo-viewer button')]; buttons.at(-1)!.focus(); document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})); expect(document.activeElement).toBe(buttons[0]);
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true})); expect(document.activeElement).toBe(buttons.at(-1));
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); await fixture.whenStable(); expect(root.querySelector('.room-photo-viewer')).toBeNull(); expect(parent).not.toHaveBeenCalled();
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); expect(parent).toHaveBeenCalledOnce();
    } finally { document.removeEventListener('keydown',parent); }
  });
  it('closes the viewer when the record changes or gallery is destroyed, and has a safe image failure state', async () => {
    const fixture = await create(), gallery = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.photo-open')!.click(); await fixture.whenStable();
    for (const url of photos) gallery.imageFailed(url); await fixture.whenStable(); expect(root.querySelector('.room-photo-viewer')?.textContent).toContain('Room photos unavailable');
    fixture.componentRef.setInput('recordId',8); await fixture.whenStable(); expect(root.querySelector('.room-photo-viewer')).toBeNull();
    root.querySelector<HTMLButtonElement>('.photo-open')!.click(); await fixture.whenStable(); const viewer = root.querySelector<HTMLDialogElement>('.room-photo-viewer')!; fixture.destroy(); expect(viewer.hasAttribute('open')).toBe(false);
  });
});
