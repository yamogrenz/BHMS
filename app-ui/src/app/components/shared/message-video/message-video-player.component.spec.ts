import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { MessageVideoPlayerComponent } from './message-video-player.component';
import { MessageMediaService } from '../../../services/message-media.service';

describe('Inline message videos',()=>{
  let fixture:ReturnType<typeof TestBed.createComponent<MessageVideoPlayerComponent>>,media:any;
  const video={id:'video-one',name:'room.mp4',mimeType:'video/mp4',sizeBytes:1024,duration:8};
  beforeEach(()=>{
    vi.stubGlobal('IntersectionObserver',undefined);
    vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:private-video');
    vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    media={load:vi.fn(()=>of(new Blob(['video'],{type:'video/mp4'})))};
    TestBed.configureTestingModule({imports:[MessageVideoPlayerComponent],providers:[{provide:MessageMediaService,useValue:media}]});
    fixture=TestBed.createComponent(MessageVideoPlayerComponent);fixture.componentRef.setInput('video',video);
  });
  afterEach(()=>{fixture.destroy();vi.restoreAllMocks();vi.unstubAllGlobals();});
  async function render(){fixture.detectChanges();await fixture.whenStable();fixture.detectChanges();}
  it('shows an inline player and loads a visible video without requiring a Play video button',async()=>{
    await render();const root=fixture.nativeElement as HTMLElement,player=root.querySelector('video')!;
    expect(media.load).toHaveBeenCalledWith(video.id);expect(player.controls).toBe(true);expect(player.hasAttribute('playsinline')).toBe(true);
    expect(player.getAttribute('src')).toBe('blob:private-video');expect(player.autoplay).toBe(false);expect(root.querySelector('.video-play')).toBeNull();
  });
  it('keeps a full player visible while a video loads and offers retry after failure',async()=>{
    const pending=new Subject<Blob>();media.load.mockReturnValueOnce(pending);await render();
    expect(fixture.nativeElement.querySelector('video')).not.toBeNull();expect(fixture.nativeElement.querySelector('[role=status]')).not.toBeNull();
    pending.error(new Error('offline'));fixture.detectChanges();expect(fixture.nativeElement.querySelector('[role=alert]')).not.toBeNull();
    fixture.nativeElement.querySelector('.video-failed button').click();fixture.detectChanges();expect(media.load).toHaveBeenCalledTimes(2);expect(fixture.componentInstance.source()).toBe('blob:private-video');
  });
  it('preserves portrait proportions and asks its parent to account for the preview height',async()=>{
    await render();const panel=fixture.componentInstance,player=fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(player,'videoWidth',{value:720});Object.defineProperty(player,'videoHeight',{value:1280});Object.defineProperty(player,'duration',{value:8});
    const loaded=vi.fn();panel.loaded.subscribe(loaded);player.dispatchEvent(new Event('loadedmetadata'));fixture.detectChanges();
    expect(panel.aspectRatio()).toBe('720 / 1280');expect(loaded).toHaveBeenCalled();expect(player.currentTime).toBe(0);expect(player.autoplay).toBe(false);
  });
  it('does not refetch unchanged video metadata and releases private blob URLs on removal',async()=>{
    await render();fixture.componentRef.setInput('video',{...video,name:'Updated name'});await render();expect(media.load).toHaveBeenCalledTimes(1);
    fixture.destroy();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:private-video');
  });
  it('cancels an old video request when the message video changes',async()=>{
    const pending=new Subject<Blob>();media.load.mockReturnValueOnce(pending);await render();
    fixture.componentRef.setInput('video',{...video,id:'video-two'});await render();pending.next(new Blob(['old']));
    expect(media.load).toHaveBeenLastCalledWith('video-two');expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });
  it('waits for a video to enter view before fetching its private file',async()=>{
    let enter:IntersectionObserverCallback|undefined;const disconnect=vi.fn(),observe=vi.fn();
    vi.stubGlobal('IntersectionObserver',class { constructor(callback:IntersectionObserverCallback){enter=callback;}observe=observe;disconnect=disconnect;});
    await render();expect(observe).toHaveBeenCalled();expect(media.load).not.toHaveBeenCalled();
    enter!([{isIntersecting:true} as IntersectionObserverEntry],{} as IntersectionObserver);fixture.detectChanges();expect(media.load).toHaveBeenCalledOnce();expect(disconnect).toHaveBeenCalled();
  });
});
