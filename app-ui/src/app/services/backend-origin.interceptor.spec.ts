import { backendUrl } from './backend-origin.interceptor';

describe('Hosted backend routing', () => {
  it('preserves the local development API address', () => {
    expect(backendUrl('http://localhost:5000/api/payments', { hostname: 'localhost', origin: 'http://localhost:4200' })).toBe('http://localhost:5000/api/payments');
  });
  it('routes deployed payment/auth APIs through the HTTPS application origin', () => {
    expect(backendUrl('http://localhost:5000/api/payments/gateway/checkout?a=1', { hostname: 'rooms.example', origin: 'https://rooms.example' })).toBe('https://rooms.example/api/payments/gateway/checkout?a=1');
  });
  it('never rewrites a provider, unrelated local service, or relative request', () => {
    for (const url of ['https://api.paymongo.com/v2/checkout_sessions','http://localhost:5001/api/auth','/api/auth','https://example.com/api/auth']) expect(backendUrl(url,{ hostname: 'rooms.example', origin: 'https://rooms.example' })).toBe(url);
  });
});
