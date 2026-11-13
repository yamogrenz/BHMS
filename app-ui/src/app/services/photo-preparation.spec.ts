import { preparePhoto, photoDataUrl, photoSelectionError } from './photo-preparation';

describe('Photo preparation before upload', () => {
  const MB=1024*1024;
  let canvas:any,draw:any,encode:any,created:any[],autoLoad:boolean,encodedSize:number;
  const large=(width=6000,height=4000)=>{
    const file=new File([new Uint8Array(2*MB)],'camera.png',{type:'image/png'});
    const header=new Uint8Array(24),view=new DataView(header.buffer);view.setUint32(0,0x89504e47);view.setUint32(16,width);view.setUint32(20,height);
    Object.defineProperty(file,'slice',{value:()=>({arrayBuffer:()=>Promise.resolve(header.buffer)}),configurable:true});return file;
  };
  beforeEach(()=>{
    created=[];autoLoad=true;encodedSize=100_000;draw=vi.fn();
    canvas={width:0,height:0,getContext:vi.fn(()=>({drawImage:draw})),toBlob:vi.fn((callback:any,type:string)=>callback(new Blob([new Uint8Array(encodedSize)],{type})))};
    encode=canvas.toBlob;
    const original=document.createElement.bind(document);vi.spyOn(document,'createElement').mockImplementation(((tag:string,options?:any)=>tag==='canvas'?canvas:original(tag,options)) as any);
    vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:photo-source');vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    vi.stubGlobal('Image',class {naturalWidth=6000;naturalHeight=4000;onload:any;onerror:any;constructor(){created.push(this);}set src(value:string){if(value&&autoLoad)queueMicrotask(()=>this.onload?.());}});
  });
  afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
  it('keeps already compact files and their bytes intact',async()=>{
    const file=new File(['photo'],'small.png',{type:'image/png'});expect(await preparePhoto(file)).toBe(file);expect(created).toHaveLength(0);
    expect(await photoDataUrl(file)).toMatch(/^data:image\/png;base64,/);
  });
  it('resizes a large camera photo to at most 2000 pixels and encodes within its upload limit',async()=>{
    const result=await preparePhoto(large());expect(result.size).toBe(encodedSize);expect(result.type).toBe('image/webp');expect(result.name).toBe('camera.webp');
    expect(draw.mock.calls[0].slice(1)).toEqual([0,0,2000,1333]);expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo-source');expect(canvas.width).toBe(0);
  });
  it('compresses photos above 50 MB and accepts the 100 MB source boundary',async()=>{
    const file=large();Object.defineProperty(file,'size',{value:75*MB});
    expect(photoSelectionError(file)).toBe('');const prepared=await preparePhoto(file,2*MB);
    expect(prepared.size).toBeLessThanOrEqual(2*MB);expect(created).toHaveLength(1);
    const boundary=large();Object.defineProperty(boundary,'size',{value:100*MB});expect(photoSelectionError(boundary)).toBe('');
  });
  it('tries lower quality when the first encoding exceeds a maintenance upload cap',async()=>{
    let calls=0;encode.mockImplementation((callback:any,type:string)=>callback(new Blob([new Uint8Array(++calls===1?2*MB+1:1000)],{type})));
    const result=await preparePhoto(large(),2*MB);expect(result.size).toBe(1000);expect(encode).toHaveBeenCalledTimes(2);
  });
  it('rejects source files over 100 MB, empty files, videos and unsupported formats before decoding',async()=>{
    const oversized=new File(['x'],'big.png',{type:'image/png'});Object.defineProperty(oversized,'size',{value:100*MB+1});
    expect(photoSelectionError(oversized)).toContain('100 MB');await expect(preparePhoto(oversized)).rejects.toThrow('100 MB');
    for(const file of [new File([],'empty.png',{type:'image/png'}),new File(['x'],'clip.mp4',{type:'video/mp4'}),new File(['x'],'doc.svg',{type:'image/svg+xml'})])await expect(preparePhoto(file)).rejects.toThrow('valid');
    expect(created).toHaveLength(0);
  });
  it('checks excessive source pixel counts before creating an image bitmap',async()=>{
    await expect(preparePhoto(large(100_000,100_000))).rejects.toThrow('40 megapixels');expect(URL.createObjectURL).not.toHaveBeenCalled();expect(created).toHaveLength(0);
  });
  it('rejects malformed large files before decoding',async()=>{
    const file=large();Object.defineProperty(file,'slice',{value:()=>({arrayBuffer:()=>Promise.resolve(new ArrayBuffer(24))}),configurable:true});
    await expect(preparePhoto(file)).rejects.toThrow('valid JPG');expect(created).toHaveLength(0);
  });
  it('decodes large selections sequentially rather than allocating several large images together',async()=>{
    autoLoad=false;const first=preparePhoto(large()),second=preparePhoto(large());await vi.waitFor(()=>expect(created).toHaveLength(1));
    created[0].onload();await first;await vi.waitFor(()=>expect(created).toHaveLength(2));created[1].onload();await second;expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
  it('cleans up a failed encoding and permits the next upload',async()=>{
    encode.mockImplementationOnce((callback:any)=>callback(null));await expect(preparePhoto(large())).rejects.toThrow('Could not prepare');
    expect(URL.revokeObjectURL).toHaveBeenCalled();expect(canvas.width).toBe(0);expect((await preparePhoto(large())).size).toBe(encodedSize);
  });
  it('fails clearly after bounded encoding attempts instead of sending an oversized result',async()=>{
    encodedSize=2*MB+1;await expect(preparePhoto(large(),2*MB)).rejects.toThrow('could not be reduced');expect(encode).toHaveBeenCalledTimes(9);expect(canvas.width).toBe(0);
  });
});
