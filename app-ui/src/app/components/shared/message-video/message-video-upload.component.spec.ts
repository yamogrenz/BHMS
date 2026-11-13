import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { MessageVideoUploadComponent } from './message-video-upload.component';
import { MessageMediaService } from '../../../services/message-media.service';
describe('Message video attachments', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<MessageVideoUploadComponent>>,
    panel: MessageVideoUploadComponent,
    media: any;
  beforeEach(() => {
    media = { upload: vi.fn(), remove: vi.fn(() => of({})) };
    TestBed.configureTestingModule({
      imports: [MessageVideoUploadComponent],
      providers: [{ provide: MessageMediaService, useValue: media }],
    });
    fixture = TestBed.createComponent(MessageVideoUploadComponent);
    panel = fixture.componentInstance;
    fixture.detectChanges();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-video');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });
  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });
  const selection = (files: File[]) => ({ target: { files, value: 'chosen' } }) as unknown as Event;
  function metadata(duration: number) {
    const original = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: any) => {
      const e = original(tag, options);
      if (tag === 'video') {
        Object.defineProperty(e, 'duration', { value: duration });
        Object.defineProperty(e, 'src', {
          set() {
            queueMicrotask(() => e.dispatchEvent(new Event('loadedmetadata')));
          },
        });
        (e as HTMLVideoElement).load = () => {};
      }
      return e;
    }) as any);
  }
  it('rejects an oversized video with a clear 20 MB error before uploading', async () => {
    await panel.choose(
      selection([
        new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'large.mp4', { type: 'video/mp4' }),
      ]),
    );
    expect(panel.error()).toContain('20 MB');
    expect(media.upload).not.toHaveBeenCalled();
  });
  it('rejects multiple files and unsupported media', async () => {
    const file = new File(['data'], 'a.mp4', { type: 'video/mp4' });
    await panel.choose(selection([file, file]));
    expect(panel.error()).toContain('one video');
    await panel.choose(selection([new File(['data'], 'a.svg', { type: 'image/svg+xml' })]));
    expect(panel.error()).toContain('MP4 or WebM');
    expect(media.upload).not.toHaveBeenCalled();
  });
  it('rejects video longer than 30 seconds before uploading', async () => {
    metadata(30.1);
    await panel.choose(selection([new File(['data'], 'long.mp4', { type: 'video/mp4' })]));
    expect(panel.error()).toContain('30 seconds');
    expect(panel.busy()).toBe(false);
    expect(media.upload).not.toHaveBeenCalled();
  });
  it('reports progress, holds the reference, and clears a sent video without deleting it', async () => {
    metadata(30);
    const events = new Subject<any>();
    media.upload.mockReturnValue(events);
    const changed = vi.fn();
    panel.changed.subscribe(changed);
    const file = new File(['data'], 'a.mp4', { type: 'video/mp4' });
    await panel.choose(selection([file]));
    expect(media.upload).toHaveBeenCalledWith(file, 'chat');
    events.next({ progress: 46 });
    expect(panel.progress()).toBe(46);
    expect(panel.busy()).toBe(true);
    events.next({ progress: 100, video: { id: 'video-id', name: 'a.mp4', duration: 30 } });
    expect(panel.busy()).toBe(false);
    expect(panel.value()?.id).toBe('video-id');
    expect(changed).toHaveBeenCalled();
    panel.clear(true);
    expect(media.remove).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
  it('keeps an upload failure visible and removes unsent references', async () => {
    metadata(5);
    const events = new Subject();
    media.upload.mockReturnValue(events);
    await panel.choose(selection([new File(['data'], 'a.webm', { type: 'video/webm' })]));
    events.error(new Error('Upload failed'));
    expect(panel.error()).toBe('Upload failed');
    expect(panel.busy()).toBe(false);
    panel.value.set({
      id: 'pending',
      name: 'a.webm',
      mimeType: 'video/webm',
      duration: 5,
      sizeBytes: 4,
    });
    panel.clear();
    expect(media.remove).toHaveBeenCalledWith('pending');
    expect(panel.value()).toBeNull();
  });
  it('opens a combined image/video picker from one accessible icon button',()=>{
    const root=fixture.nativeElement as HTMLElement;
    const input=root.querySelector<HTMLInputElement>('.message-media-input')!;
    const button=root.querySelector<HTMLButtonElement>('[aria-label="Add photo or video"]')!;
    const click=vi.spyOn(input,'click').mockImplementation(()=>{});
    button.click();expect(click).toHaveBeenCalledOnce();expect(input.accept).toContain('image/jpeg');expect(input.accept).toContain('video/mp4');expect(input.multiple).toBe(true);
    expect(button.querySelector('img')?.getAttribute('src')).toBe('/assets/icons/message-media.png');
  });
  it('routes photos from the combined picker without starting a video upload',async()=>{
    const photos=[new File(['photo'],'room.png',{type:'image/png'}),new File(['photo'],'view.webp',{type:'image/webp'})];
    const selected=vi.fn();panel.photosSelected.subscribe(selected);const event=selection(photos);
    await panel.chooseMedia(event);expect(selected).toHaveBeenCalledWith(photos);expect(media.upload).not.toHaveBeenCalled();expect((event.target as HTMLInputElement).value).toBe('');
  });
  it('accepts a photo and one video together and rejects extra files without partial selection',async()=>{
    metadata(3);const video={id:'combined-video',name:'visit.mp4',mimeType:'video/mp4',sizeBytes:4,duration:3};media.upload.mockReturnValue(of({progress:100,video}));
    const selected=vi.fn();panel.photosSelected.subscribe(selected);const photo=new File(['photo'],'room.png',{type:'image/png'});
    await panel.chooseMedia(selection([photo,new File(['data'],'visit.mp4',{type:'video/mp4'})]));expect(selected).toHaveBeenCalledWith([photo]);expect(panel.value()?.id).toBe(video.id);
    panel.photoCount=3;selected.mockClear();await panel.chooseMedia(selection([photo]));expect(panel.error()).toContain('up to 3');expect(selected).not.toHaveBeenCalled();
  });
  it('rejects a photo above the 100 MB source cap and preserves the existing attachments',async()=>{
    const selected=vi.fn();panel.photosSelected.subscribe(selected);
    await panel.chooseMedia(selection([Object.defineProperty(new File(['photo'], 'large.png', {type:'image/png'}), 'size', {value:100 * 1024 * 1024 + 1})]));
    expect(panel.error()).toContain('100 MB');expect(selected).not.toHaveBeenCalled();expect(media.upload).not.toHaveBeenCalled();
  });

  it('accepts a photo above the former 50 MB limit for preparation by its photo handler',async()=>{
    const photo=new File(['photo'],'camera.png',{type:'image/png'});Object.defineProperty(photo,'size',{value:75*1024*1024});
    const selected=vi.fn();panel.photosSelected.subscribe(selected);await panel.chooseMedia(selection([photo]));
    expect(selected).toHaveBeenCalledWith([photo]);expect(panel.error()).toBe('');expect(media.upload).not.toHaveBeenCalled();
  });

});
