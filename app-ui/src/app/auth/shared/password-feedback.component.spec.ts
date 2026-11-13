import { TestBed } from '@angular/core/testing';
import { PasswordFeedbackComponent } from './password-feedback.component';
vi.mock('@zxcvbn-ts/core', () => ({
  ZxcvbnFactory: class {
    check(value: string) {
      return {
        score: value.includes('password') ? 0 : 4,
        feedback: {
          warning: value.includes('password') ? 'Avoid common words.' : '',
          suggestions: [],
        },
      };
    }
  },
}));
vi.mock('@zxcvbn-ts/language-common', () => ({ dictionary: {}, adjacencyGraphs: {} }));
vi.mock('@zxcvbn-ts/language-en', () => ({ dictionary: {}, translations: {} }));
describe('Local password strength feedback', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('shows readable guidance and no complexity checklist before typing', () => {
    const f = TestBed.createComponent(PasswordFeedbackComponent);
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('15–128');
    expect(f.nativeElement.querySelector('.strength')).toBeNull();
  });
  it('gives feedback without displaying the password and clears it when the field is cleared', async () => {
    const f = TestBed.createComponent(PasswordFeedbackComponent);
    f.componentRef.setInput('password', 'cedar lake glacier orbit');
    f.detectChanges();
    await new Promise((r) => setTimeout(r, 350));
    await f.whenStable();
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Strong');
    expect(f.nativeElement.textContent).not.toContain('cedar lake glacier orbit');
    f.componentRef.setInput('password', '');
    f.detectChanges();
    expect(f.nativeElement.querySelector('.strength')).toBeNull();
  });
});
