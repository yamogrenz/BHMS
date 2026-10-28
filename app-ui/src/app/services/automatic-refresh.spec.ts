import { automaticRefresh } from './automatic-refresh';

describe('Visible-page automatic refresh',()=>{
  let stop:()=>void;
  beforeEach(()=>{vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');});
  afterEach(()=>{stop?.();vi.restoreAllMocks();vi.useRealTimers();});
  it('refreshes every five seconds without fetching from hidden tabs',()=>{
    const refresh=vi.fn();stop=automaticRefresh(refresh);
    vi.advanceTimersByTime(4999);expect(refresh).not.toHaveBeenCalled();vi.advanceTimersByTime(1);expect(refresh).toHaveBeenCalledOnce();
    vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');vi.advanceTimersByTime(10000);expect(refresh).toHaveBeenCalledOnce();
  });
  it('refreshes on return, browser focus and network reconnection',()=>{
    const refresh=vi.fn();stop=automaticRefresh(refresh);
    document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));
    expect(refresh).toHaveBeenCalledTimes(3);
    vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');window.dispatchEvent(new Event('online'));expect(refresh).toHaveBeenCalledTimes(3);
  });
  it('removes all timers and listeners when the page is destroyed',()=>{
    const refresh=vi.fn();stop=automaticRefresh(refresh);stop();stop();
    vi.advanceTimersByTime(20000);document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));
    expect(refresh).not.toHaveBeenCalled();
  });
});
