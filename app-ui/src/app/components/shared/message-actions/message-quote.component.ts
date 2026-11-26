import { Component, input, output } from '@angular/core';
import { MessageQuote } from '../../../services/message-revision';

@Component({
  selector: 'app-message-quote',
  template: `
    <div class="quote">
      <div class="quote-text"><strong>{{ dismissible() ? 'Replying to' : 'Reply to message' }}</strong>
        <p>{{ quote().body === '' ? 'Attachment' : (quote().body ?? 'Original message unavailable') }}</p>
      </div>
      @if (dismissible()) {
        <button type="button" (click)="dismissed.emit()" aria-label="Cancel reply">&#215;</button>
      }
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; margin: 4px 0; }
    .quote { display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 5px 8px; border-inline-start: 3px solid #58a798; border-radius: 6px;
      background: #eaf4f1; color: #2b5551; text-align: start; }
    .quote-text { min-width: 0; }
    strong { font-size: .75rem; }
    p { margin: 0; font-size: .8rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    button { flex: 0 0 36px; min-height: 36px; border: 0; border-radius: 6px; background: transparent;
      color: #12675e; font-size: 1.2rem; cursor: pointer; }
    button:focus-visible { outline: 2px solid #328c7e; }
  `],
})
export class MessageQuoteComponent {
  readonly quote = input.required<MessageQuote>();
  readonly dismissible = input(false);
  readonly dismissed = output<void>();
}
