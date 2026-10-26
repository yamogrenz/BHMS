import { TestBed } from '@angular/core/testing';
import { NOTIFICATION_DURATION_MS, transientMessage } from './transient-message';

describe('Ten-second pop-up messages',()=>{
  beforeEach(()=>{vi.useFakeTimers();TestBed.configureTestingModule({});});
  afterEach(()=>{TestBed.resetTestingModule();vi.useRealTimers();});
  const create=()=>TestBed.runInInjectionContext(()=>transientMessage());
  it('retains a message for the full ten seconds, then removes it',()=>{
    const message=create();message.set('Request sent.');vi.advanceTimersByTime(NOTIFICATION_DURATION_MS-1);expect(message()).toBe('Request sent.');vi.advanceTimersByTime(1);expect(message()).toBe('');expect(vi.getTimerCount()).toBe(0);
  });
  it('resets the timeout for new messages, including identical repeated text',()=>{
    const message=create();message.set('Saved.');vi.advanceTimersByTime(9000);message.set('Saved.');vi.advanceTimersByTime(1000);expect(message()).toBe('Saved.');
    vi.advanceTimersByTime(8999);expect(message()).toBe('Saved.');message.set('Another update.');vi.advanceTimersByTime(9999);expect(message()).toBe('Another update.');vi.advanceTimersByTime(1);expect(message()).toBe('');
  });
  it('cancels the old timer when X clears a message and does not dismiss the next message early',()=>{
    const message=create();message.set('First');vi.advanceTimersByTime(9000);message.set('');expect(vi.getTimerCount()).toBe(0);
    message.set('Second');vi.advanceTimersByTime(1000);expect(message()).toBe('Second');vi.advanceTimersByTime(9000);expect(message()).toBe('');
  });
  it('expires separate pop-ups independently and supports signal updates',()=>{
    const first=create(),second=create();first.set('First');vi.advanceTimersByTime(5000);second.update(()=> 'Second');vi.advanceTimersByTime(5000);
    expect(first()).toBe('');expect(second()).toBe('Second');vi.advanceTimersByTime(5000);expect(second()).toBe('');
  });
  it('cleans up timers when the owning component/service is destroyed',()=>{
    const message=create();message.set('Saved');expect(vi.getTimerCount()).toBe(1);TestBed.resetTestingModule();expect(vi.getTimerCount()).toBe(0);
    message.set('Late response');expect(vi.getTimerCount()).toBe(0);expect(message()).toBe('Saved');
  });
});
