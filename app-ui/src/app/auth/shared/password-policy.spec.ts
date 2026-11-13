import { FormControl } from '@angular/forms';
import { PasswordPolicyDirective, passwordProblem } from './password-policy';
describe('Shared password policy', () => {
  it('counts normalized Unicode code points consistently rather than bytes or UTF-16 units', () => {
    for (const value of [
      'sky river cedar amber',
      '🦋'.repeat(15),
      'é'.repeat(128),
      'a\u0302\u0301'.repeat(127) + 'x',
      'e\u0301'.repeat(15),
    ])
      expect(passwordProblem(value)).toBe('');
    for (const value of [
      'a'.repeat(14),
      '🦋'.repeat(14),
      'é'.repeat(129),
      'bad\ud800password-phrase',
      undefined,
    ])
      expect(passwordProblem(value)).toContain('15–128');
  });
  it('exposes validation errors to Angular forms without blocking paste or adding complexity requirements', () => {
    const directive = new PasswordPolicyDirective();
    expect(directive.validate(new FormControl('short'))).toEqual({ passwordPolicy: true });
    expect(directive.validate(new FormControl('cedar lake river moon'))).toBeNull();
    expect(directive.validate(new FormControl(''))).toBeNull();
  });
});
