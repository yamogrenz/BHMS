import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { VisitRequestEditorComponent } from './visit-request-editor.component';

describe('Pending visit request editor', () => {
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'), close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(() => {
    if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  const visit = { id: 12, status: 'pending', room_number: '101', owner_id: 44, boarding_house_name: 'Main property', preferred_visit_date: '2026-10-30', preferred_visit_time: '17:52:00', message: 'Original request' };
  let http: HttpTestingController;
  beforeEach(async () => { TestBed.configureTestingModule({ imports:[VisitRequestEditorComponent], providers: [provideHttpClient(), provideHttpClientTesting()] }); await TestBed.compileComponents(); http = TestBed.inject(HttpTestingController); });
  afterEach(() => http.verify());
  async function setup(status = 'pending') {
    const fixture = TestBed.createComponent(VisitRequestEditorComponent);
    fixture.componentRef.setInput('visit', { ...visit, status }); fixture.componentRef.setInput('token', 'tenant-token');
    await fixture.whenStable(); fixture.detectChanges();
    return fixture;
  }
  it('prefills the saved schedule and message without allowing room or status changes', async () => {
    const fixture = await setup(), editor = fixture.componentInstance;
    expect(editor.date).toBe('2026-10-30'); expect(editor.time).toBe('17:52'); expect(editor.message).toBe(visit.message);
    expect(fixture.nativeElement.querySelectorAll('input')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('select')).toBeNull();
    expect(document.activeElement?.getAttribute('name')).toBe('visitDate');
  });
  it('sends one authenticated update with an original snapshot and preserves contact details on success', async () => {
    const fixture = await setup(), editor = fixture.componentInstance, saved = vi.fn(); editor.saved.subscribe(saved);
    editor.date = '2026-11-02'; editor.time = '10:30'; editor.message = 'Updated request'; editor.review(); editor.save(); editor.save();
    const request = http.expectOne('http://localhost:5000/api/visits/mine/12');
    expect(request.request.method).toBe('PATCH'); expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');
    expect(request.request.body).toEqual({ preferredVisitDate: '2026-11-02', preferredVisitTime: '10:30', message: 'Updated request', expected: { preferredVisitDate: visit.preferred_visit_date, preferredVisitTime: visit.preferred_visit_time, message: visit.message } });
    request.flush({ id: '12', status: 'pending', preferred_visit_date: '2026-11-02', preferred_visit_time: '10:30:00', message: 'Updated request' });
    expect(saved).toHaveBeenCalledWith(expect.objectContaining({ id: 12, owner_id: 44, status: 'pending', message: 'Updated request' })); expect(editor.saving()).toBe(false);
  });
  it.each(['approved', 'declined', 'cancelled'])('blocks saving when the current status is %s', async status => {
    const fixture = await setup(status); fixture.componentInstance.save();
    expect(fixture.nativeElement.querySelector('fieldset').disabled).toBe(true); expect(fixture.nativeElement.querySelector('.editor-save').disabled).toBe(true); http.expectNone(() => true);
  });
  it('keeps a draft during polling, but blocks editing after an owner changes its status', async () => {
    const fixture = await setup(), editor = fixture.componentInstance; editor.message = 'Unsaved draft';
    fixture.componentRef.setInput('visit', { ...visit, message: 'Someone else edited this' }); await fixture.whenStable(); expect(editor.message).toBe('Unsaved draft');
    fixture.componentRef.setInput('visit', { ...visit, status: 'approved' }); await fixture.whenStable(); editor.save(); http.expectNone(() => true);
    expect(fixture.nativeElement.textContent).toContain('no longer pending');
  });
  it('retains the draft on a retryable error and permits retrying', async () => {
    const fixture = await setup(), editor = fixture.componentInstance; editor.message = 'Keep this draft'; editor.review(); editor.save();
    http.expectOne(() => true).flush({ message: 'Try again later' }, { status: 503, statusText: 'Unavailable' });
    expect(editor.message).toBe('Keep this draft'); expect(editor.error()).toBe('Try again later'); expect(editor.saving()).toBe(false);
    editor.review(); editor.save(); http.expectOne(() => true).flush({ ...visit, message: editor.message });
  });
  it('refreshes on a stale-write conflict without silently overwriting or retrying', async () => {
    const fixture = await setup(), editor = fixture.componentInstance, refresh = vi.fn(); editor.refreshRequested.subscribe(refresh); editor.message = 'My draft'; editor.review(); editor.save();
    http.expectOne(() => true).flush({ message: 'Request changed. Reopen it.' }, { status: 409, statusText: 'Conflict' });
    expect(editor.conflict()).toBe(true); expect(refresh).toHaveBeenCalledOnce(); expect(editor.message).toBe('My draft'); editor.save(); http.expectNone(() => true);
  });
  it('validates dates, times and message length before sending anything', async () => {
    const fixture = await setup(), editor = fixture.componentInstance;
    for (const [date, time, message] of [['2026-02-30', '10:30', ''], ['2026-11-02', '24:30', ''], ['2026-11-02', '10:30', 'x'.repeat(1001)]]) {
      editor.date = date; editor.time = time; editor.message = message; editor.review(); expect(editor.error()).toContain('valid date and time');
    }
    http.expectNone(() => true);
  });
  it('Escape closes only the editor, and cannot discard a save in progress', async () => {
    const fixture = await setup(), editor = fixture.componentInstance, cancel = vi.fn(), parent = vi.fn(); editor.cancelled.subscribe(cancel);
    document.addEventListener('keydown', parent);
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); expect(cancel).toHaveBeenCalledOnce(); expect(parent).not.toHaveBeenCalled();
      editor.message='Changed'; editor.review(); editor.save(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); expect(cancel).toHaveBeenCalledOnce();
      http.expectOne(() => true).flush(visit);
    } finally { document.removeEventListener('keydown', parent); }
  });
  it('cancels an outstanding HTTP subscription when the editor is destroyed', async () => {
    const fixture = await setup(), editor=fixture.componentInstance; editor.message='Changed';editor.review();editor.save(); const request = http.expectOne(() => true); fixture.destroy(); expect(request.cancelled).toBe(true);
  });
  it('disables Save initially and after each change is reverted, with no update for unchanged requests',async()=>{
    const fixture=await setup(),editor=fixture.componentInstance,button=fixture.nativeElement.querySelector('.editor-save');
    expect(button.disabled).toBe(true);editor.review();editor.save();http.expectNone(()=>true);
    for(const [key,value]of [['date','2026-11-01'],['time','09:00'],['message','Different message']] as const){
      const original=editor[key];editor[key]=value;fixture.changeDetectorRef.markForCheck();await fixture.whenStable();expect(button.disabled).toBe(false);
      editor[key]=original;fixture.changeDetectorRef.markForCheck();await fixture.whenStable();expect(button.disabled).toBe(true);
    }
  });
  it('requires a save confirmation and submits the reviewed snapshot only',async()=>{
    const fixture=await setup(),editor=fixture.componentInstance;editor.message='Reviewed message';editor.save();http.expectNone(()=>true);
    editor.review();await fixture.whenStable();expect(fixture.nativeElement.querySelector('.editor-confirmation[open]')).not.toBeNull();http.expectNone(()=>true);
    editor.message='A later local change';fixture.nativeElement.querySelector('.editor-confirm-action').click();
    const request=http.expectOne(()=>true);expect(request.request.body.message).toBe('Reviewed message');request.flush({...visit,message:'Reviewed message'});
  });
  it('preserves unsaved changes on Keep editing and only emits cancel on explicit discard',async()=>{
    const fixture=await setup(),editor=fixture.componentInstance,cancelled=vi.fn();editor.cancelled.subscribe(cancelled);editor.message='Draft';editor.cancel();await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.is-discard[open]')).not.toBeNull();expect(cancelled).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('.editor-keep-editing').click();await fixture.whenStable();expect(editor.message).toBe('Draft');expect(editor.decision()).toBeNull();
    editor.cancel();await fixture.whenStable();fixture.nativeElement.querySelector('.editor-confirm-action').click();expect(cancelled).toHaveBeenCalledOnce();http.expectNone(()=>true);
  });
});
