import { Component, effect, input, signal } from '@angular/core';
import type { ZxcvbnFactory } from '@zxcvbn-ts/core';
import { passwordProblem } from './password-policy';
let estimator: Promise<ZxcvbnFactory> | undefined;
async function estimate(password: string, context: string) {
  estimator ??= Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-en'),
  ])
    .then(
      ([core, common, en]) =>
        new core.ZxcvbnFactory({
          translations: en.translations,
          graphs: common.adjacencyGraphs,
          dictionary: { ...common.dictionary, ...en.dictionary },
        }),
    )
    .catch((error) => {
      estimator = undefined;
      throw error;
    });
  return (await estimator).check(password.normalize('NFC'), [
    'kalirent',
    'boarding',
    ...context.split(/\s+/).filter(Boolean),
  ]);
}
@Component({
  selector: 'app-password-feedback',
  templateUrl: './password-feedback.component.html',
  styleUrl: './password-feedback.component.css',
})
export class PasswordFeedbackComponent {
  readonly password = input('');
  readonly context = input('');
  readonly hintId = input('password-guidance');
  readonly score = signal<number | null>(null);
  readonly hint = signal('');
  readonly checking = signal(false);
  readonly labels = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'];
  constructor() {
    effect((onCleanup) => {
      const value = this.password(),
        context = this.context();
      let active = true;
      this.score.set(null);
      this.hint.set('');
      this.checking.set(false);
      const problem = value ? passwordProblem(value) : '';
      if (problem) {
        this.score.set(0);
        this.hint.set(problem);
        return;
      }
      if (!value) return;
      this.checking.set(true);
      const timer = setTimeout(() => {
        void estimate(value, context)
          .then((result) => {
            if (!active) return;
            this.score.set(result.score);
            this.hint.set(
              result.feedback.warning ||
                result.feedback.suggestions[0] ||
                'Use a unique password you do not use elsewhere.',
            );
            this.checking.set(false);
          })
          .catch(() => {
            if (active) {
              this.checking.set(false);
              this.hint.set(
                'Strength estimate unavailable. The server will check your password when submitted.',
              );
            }
          });
      }, 200);
      onCleanup(() => {
        active = false;
        clearTimeout(timer);
      });
    });
  }
}
