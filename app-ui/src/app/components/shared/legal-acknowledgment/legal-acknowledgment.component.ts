import { Component, input, output } from '@angular/core';
@Component({
  selector: 'app-legal-acknowledgment',
  template: ` <div class="legal-choices" role="group" aria-label="Privacy and Terms of Use">
    <label
      ><input
        type="checkbox"
        [checked]="privacy()"
        [disabled]="disabled()"
        (change)="privacyChange.emit($any($event.target).checked)"
        required
      /><span
        >I acknowledge the
        <a href="/privacy" target="_blank" rel="noopener">Privacy Notice</a>.</span
      ></label
    >
    <label
      ><input
        type="checkbox"
        [checked]="terms()"
        [disabled]="disabled()"
        (change)="termsChange.emit($any($event.target).checked)"
        required
      /><span
        >I agree to the <a href="/terms" target="_blank" rel="noopener">Terms of Use</a>.</span
      ></label
    >
  </div>`,
  styles: [
    `
      :host {
        display: block;
      }
      .legal-choices {
        display: grid;
        gap: 9px;
        margin: 14px 0;
      }
      .legal-choices label {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        margin: 0;
        color: #48635e;
        font-size: 12px;
        line-height: 1.6;
        font-weight: 400;
      }
      .legal-choices input {
        flex: 0 0 18px;
        width: 18px;
        height: 18px;
        min-height: 18px;
        margin: 1px 0 0;
        padding: 0;
        accent-color: #147b6d;
      }
      .legal-choices a {
        color: #126d63;
        text-decoration: underline;
        text-underline-offset: 3px;
      }
      .legal-choices a:focus-visible {
        outline: 2px solid #168678;
        outline-offset: 2px;
      }
    `,
  ],
})
export class LegalAcknowledgmentComponent {
  readonly privacy = input(false);
  readonly terms = input(false);
  readonly disabled = input(false);
  readonly privacyChange = output<boolean>();
  readonly termsChange = output<boolean>();
}
