import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { backgroundRefresh, backgroundViewInterceptor, preserveView } from './background-refresh';

describe('Background refresh preserves the current view',()=>{
 let pane:HTMLDivElement;
 beforeEach(()=>{pane=document.createElement('div');document.body.append(pane);vi.spyOn(window,'scrollTo').mockImplementation(()=>{});});
 afterEach(()=>{pane.remove();TestBed.resetTestingModule();vi.restoreAllMocks();});
 it('restores nested vertical and horizontal scroll after a background response',()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(withInterceptors([backgroundViewInterceptor])),provideHttpClientTesting()]});
  pane.scrollTop=180;pane.scrollLeft=40;
  backgroundRefresh(()=>TestBed.inject(HttpClient).get('/api/rooms').subscribe(()=>{pane.scrollTop=0;pane.scrollLeft=0;}));
  TestBed.inject(HttpTestingController).expectOne('/api/rooms').flush([]);TestBed.tick();
  expect(pane.scrollTop).toBe(180);expect(pane.scrollLeft).toBe(40);
 });
 it('leaves explicit navigation and filter requests in control of their scrolling',()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(withInterceptors([backgroundViewInterceptor])),provideHttpClientTesting()]});
  pane.scrollTop=180;TestBed.inject(HttpClient).get('/api/rooms').subscribe(()=>pane.scrollTop=0);
  TestBed.inject(HttpTestingController).expectOne('/api/rooms').flush([]);TestBed.tick();expect(pane.scrollTop).toBe(0);
 });
 it('does not overwrite a scroll after user interaction',()=>{
  pane.scrollTop=180;const restore=preserveView();window.dispatchEvent(new Event('wheel'));pane.scrollTop=230;restore();expect(pane.scrollTop).toBe(230);
 });
 it('does not restore an old screen after navigation',()=>{
  pane.scrollTop=180;const original=location.href,restore=preserveView();history.replaceState(null,'','#different-screen');pane.scrollTop=0;restore();expect(pane.scrollTop).toBe(0);history.replaceState(null,'',original);
 });
 it('keeps chat auto-follow in control of the conversation scroll',()=>{
  pane.className='support-thread-body';pane.scrollTop=180;const restore=preserveView();pane.scrollTop=260;restore();expect(pane.scrollTop).toBe(260);
 });
 it('keeps independent refresh scopes isolated after exceptions',()=>{
  expect(()=>backgroundRefresh(()=>{throw Error('fixture');})).toThrow('fixture');
  TestBed.configureTestingModule({providers:[provideHttpClient(withInterceptors([backgroundViewInterceptor])),provideHttpClientTesting()]});
  pane.scrollTop=180;TestBed.inject(HttpClient).get('/api/rooms').subscribe(()=>pane.scrollTop=0);
  TestBed.inject(HttpTestingController).expectOne('/api/rooms').flush([]);TestBed.tick();expect(pane.scrollTop).toBe(0);
 });
});
