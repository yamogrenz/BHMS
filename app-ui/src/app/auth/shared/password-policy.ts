import { Directive, forwardRef } from '@angular/core';
import { AbstractControl, NG_VALIDATORS, ValidationErrors, Validator } from '@angular/forms';
export const PASSWORD_MIN = 15,
  PASSWORD_MAX = 128;
export function passwordProblem(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > PASSWORD_MAX * 8 ||
    /[\uD800-\uDFFF]/u.test(value)
  )
    return 'Use 15–128 characters.';
  const length = [...value.normalize('NFC')].length;
  return length < PASSWORD_MIN || length > PASSWORD_MAX
    ? 'Use 15–128 characters. A phrase of several unrelated words works well.'
    : '';
}
@Directive({
  selector: '[appPasswordPolicy]',
  providers: [
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => PasswordPolicyDirective), multi: true },
  ],
})
export class PasswordPolicyDirective implements Validator {
  validate(control: AbstractControl): ValidationErrors | null {
    return control.value && passwordProblem(control.value) ? { passwordPolicy: true } : null;
  }
}
