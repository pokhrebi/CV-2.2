import { AfterViewInit, Directive, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output } from '@angular/core';

const FOCUSABLE = [
  'a[href]', 'area[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])', 'textarea:not([disabled])', 'iframe', '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

/**
 * Accessible modal behaviour (WCAG 2.1.2, 2.4.3): marks the element as a modal dialog,
 * moves focus into it, keeps Tab/Shift+Tab inside it, closes on Escape and
 * returns focus to whatever opened it.
 *
 * Usage: <div class="dialog" appDialog [dialogLabelledBy]="'title-id'" (dismiss)="close()">
 */
@Directive({
  selector: '[appDialog]',
  standalone: false,
  host: {
    'role': 'dialog',
    'aria-modal': 'true',
    'tabindex': '-1',
    '[attr.aria-labelledby]': 'dialogLabelledBy || null',
    '[attr.aria-label]': 'dialogLabel || null'
  }
})
export class DialogDirective implements AfterViewInit, OnDestroy {
  @Input() dialogLabelledBy?: string;
  @Input() dialogLabel?: string;
  @Output() dismiss = new EventEmitter<void>();

  private previouslyFocused: HTMLElement | null = null;

  constructor(private host: ElementRef<HTMLElement>) {
    if (typeof document !== 'undefined') {
      this.previouslyFocused = document.activeElement as HTMLElement | null;
    }
  }

  ngAfterViewInit(): void {
    // Defer so content projected by @if blocks has rendered.
    setTimeout(() => {
      const el = this.host.nativeElement;
      if (el.contains(document.activeElement)) return;
      const preferred = el.querySelector<HTMLElement>('[autofocus], [data-autofocus]');
      (preferred || this.focusables()[0] || el).focus({ preventScroll: true });
    });
  }

  ngOnDestroy(): void {
    const target = this.previouslyFocused;
    if (target && typeof target.focus === 'function' && document.contains(target)) {
      setTimeout(() => target.focus({ preventScroll: true }));
    }
  }

  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.dismiss.emit();
      return;
    }
    if (event.key !== 'Tab') return;

    const items = this.focusables();
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === this.host.nativeElement)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter(el => el.offsetParent !== null || el.getClientRects().length > 0);
  }
}
