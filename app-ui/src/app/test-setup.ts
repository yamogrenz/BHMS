import { afterEach, beforeEach, vi } from 'vitest';

// jsdom has the dialog element but does not implement its modal methods.
function installDialogFallback(): void {
  if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement) { this.open = true; },
    });
  }
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement) { this.open = false; },
    });
  }
}

if (typeof HTMLElement.prototype.scrollIntoView !== 'function') {
  HTMLElement.prototype.scrollIntoView = function () {};
}
if (typeof HTMLElement.prototype.scrollTo !== 'function') {
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
    configurable: true,
    writable: true,
    value(this: HTMLElement, options: ScrollToOptions | number, y?: number) {
      if (typeof options === 'number') {
        this.scrollLeft = options;
        this.scrollTop = y ?? this.scrollTop;
      } else if (options) {
        this.scrollLeft = options.left ?? this.scrollLeft;
        this.scrollTop = options.top ?? this.scrollTop;
      }
    },
  });
}

installDialogFallback();
beforeEach(installDialogFallback);
afterEach(() => {
  vi.useRealTimers();
});
