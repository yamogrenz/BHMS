import {paymentTimeRemaining} from './payment-time-remaining';
describe('Payment deadline countdown',()=>{
 const now=Date.parse('2026-11-16T10:00:00Z');
 it('uses the absolute instant and rounds up partial minutes',()=>{
  expect(paymentTimeRemaining('2026-11-16T22:00:00+08:00',now)).toBe('4h remaining');
  expect(paymentTimeRemaining('2026-11-16T10:30:01Z',now)).toBe('31m remaining');
  expect(paymentTimeRemaining('2026-11-16T11:20:00Z',now)).toBe('1h 20m remaining');
 });
 it('marks a passed deadline without a negative countdown',()=>{
  expect(paymentTimeRemaining('2026-11-16T10:00:00Z',now)).toBe('Payment deadline reached');
  expect(paymentTimeRemaining('2026-11-15T10:00:00Z',now)).toBe('Payment deadline reached');
  expect(paymentTimeRemaining(null,now)).toBe('');expect(paymentTimeRemaining('invalid',now)).toBe('');
 });
});
