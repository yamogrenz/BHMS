import { SidebarBadgeState } from './sidebar-badge-state';
import type { Conversation } from '../../../../services/messaging.service';

describe('Sidebar notification acknowledgement',()=>{
  const chat=(count=3,time='2026-10-24T12:00:00Z'):Conversation=>({id:1,contact_id:2,contact_name:'Tenant',contact_role:'tenant',unread_count:count,last_message:'Hello',last_message_at:time,updated_at:time,recipient_last_read_id:0});
  beforeEach(()=>{localStorage.removeItem('bhms:owner:901:sidebar-seen-v1');localStorage.removeItem('bhms:owner:902:sidebar-seen-v1');});
  it('clears only the visited record tab and counts only subsequent arrivals',()=>{const state=new SidebarBadgeState();state.restore('owner:901');expect(state.count('bookings',[1,2])).toBe(2);state.acknowledge('bookings',[1,2]);expect(state.count('bookings',[1,2])).toBe(0);expect(state.count('visits',[1,2])).toBe(2);expect(state.count('bookings',[1,2,3])).toBe(1);state.acknowledge('bookings',[1,2,3]);expect(state.count('bookings',[1,2,3])).toBe(0);});
  it('retains acknowledgement after refresh and isolates accounts',()=>{const state=new SidebarBadgeState();state.restore('owner:901');state.acknowledge('payments',[10]);const refreshed=new SidebarBadgeState();refreshed.restore('owner:901');expect(refreshed.count('payments',[10])).toBe(0);refreshed.restore('owner:902');expect(refreshed.count('payments',[10])).toBe(1);refreshed.restore('owner:901');expect(refreshed.count('payments',[10,11])).toBe(1);});

  it('adds maintenance acknowledgement without losing older saved sidebar state', () => {
    localStorage.setItem('bhms:owner:901:sidebar-seen-v1',JSON.stringify({bookings:['1'],visits:[],payments:[],messages:{}}));
    const state=new SidebarBadgeState(); state.restore('owner:901');
    expect(state.count('bookings',[1])).toBe(0); expect(state.count('maintenance',[8])).toBe(1);
    state.acknowledge('maintenance',[8]);
    const restored=new SidebarBadgeState(); restored.restore('owner:901');
    expect(restored.count('maintenance',[8,9])).toBe(1); expect(restored.count('bookings',[1])).toBe(0);
  });
  it('clears the message badge without changing chat unread counts',()=>{const state=new SidebarBadgeState(),chats=[chat()];state.restore('owner:901');expect(state.messageCount(chats)).toBe(3);state.observeMessages(chats,true);expect(state.messageCount(chats)).toBe(0);expect(chats[0].unread_count).toBe(3);expect(state.messageCount([chat(4,'2026-10-24T12:01:00Z')])).toBe(1);expect(state.messageCount([chat(5,'2026-10-24T12:02:00Z')])).toBe(2);});
  it('recognizes new arrivals after existing messages have been read',()=>{const state=new SidebarBadgeState();state.observeMessages([chat()],true);state.observeMessages([chat(0)],false);expect(state.messageCount([chat(1,'2026-10-24T12:02:00Z')])).toBe(1);state.observeMessages([chat(1,'2026-10-24T12:02:00Z')],true);expect(state.messageCount([chat(1,'2026-10-24T12:02:00Z')])).toBe(0);});
  it('counts arrivals sharing a timestamp without persisting message text',()=>{const state=new SidebarBadgeState();state.restore('owner:901');state.observeMessages([chat()],true);expect(state.messageCount([chat(4)])).toBe(1);expect(localStorage.getItem('bhms:owner:901:sidebar-seen-v1')).not.toContain('Hello');});
  it('ignores corrupt saved data and works when browser storage throws',()=>{localStorage.setItem('bhms:owner:901:sidebar-seen-v1','{"bookings":null}');const state=new SidebarBadgeState();state.restore('owner:901');expect(state.count('bookings',[1])).toBe(1);const saved=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('blocked');});state.acknowledge('bookings',[1]);expect(state.count('bookings',[1])).toBe(0);saved.mockRestore();});
});
