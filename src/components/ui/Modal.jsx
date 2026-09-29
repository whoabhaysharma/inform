import { useEffect, useRef, useCallback } from 'react';
import { LABEL, BTN_GHOST } from './styles';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Accessible dialog used by every overlay in the app.
 *
 * Handles the things the hand-rolled modals were missing: Esc to close, a
 * Tab focus trap so focus cannot wander behind the overlay, focus moved in on
 * open and restored on close, background scroll lock, and the dialog roles
 * assistive tech needs.
 */
const Modal = ({
  open,
  onClose,
  title,
  subtitle,
  children,
  size = 'max-w-2xl',
  height = false,
  closeOnBackdrop = true,
  labelledBy = 'modal-title',
}) => {
  const panelRef = useRef(null);
  const previouslyFocused = useRef(null);

  const focusables = useCallback(
    () => {
      if (!panelRef.current) return [];
      return Array.from(panelRef.current.querySelectorAll(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
    },
    []
  );

  // Move focus in on open, and put it back where it came from on close.
  useEffect(() => {
    if (!open) return undefined;

    previouslyFocused.current = document.activeElement;
    const first = focusables()[0];
    if (first) first.focus();

    return () => {
      const target = previouslyFocused.current;
      if (target && typeof target.focus === 'function') target.focus();
    };
  }, [open, focusables]);

  // Esc closes; Tab cycles within the panel.
  useEffect(() => {
    if (!open) return undefined;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;

      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      if (e.shiftKey && (active === first || !panelRef.current?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose, focusables]);

  // Stop the page behind the overlay from scrolling.
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-black/95 flex items-center justify-center backdrop-blur-3xl z-[1000] p-4 sm:p-6"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={`${size} ${
          height
            ? 'h-[92vh] sm:h-[85vh] flex flex-col min-h-0 overflow-hidden'
            : 'max-h-[92vh] sm:max-h-[90vh] flex flex-col min-h-0'
        } custom-scrollbar relative bg-[#0a0a0a] border border-white/5 shadow-2xl`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className={`${BTN_GHOST} absolute top-4 right-4 sm:top-6 sm:right-6 z-10 text-3xl font-light leading-none`}
        >
          <span aria-hidden="true">&times;</span>
        </button>

        {(title || subtitle) && (
          <header className="shrink-0 px-6 sm:px-10 lg:px-12 pt-6 sm:pt-10 pb-5 sm:pb-8 pr-14 border-b border-white/5">
            {title && (
              <h2 id={labelledBy} className="text-2xl sm:text-3xl font-bold tracking-tighter">
                {title}
              </h2>
            )}
            {subtitle && <p className={`${LABEL} text-neutral-500 mt-2 break-words`}>{subtitle}</p>}
          </header>
        )}

        {/* min-h-0 + overflow-y-auto is what actually makes the body scroll inside
            a fixed-height panel; without it flex children just overflow and get
            clipped by the dialog instead of being reachable. */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-6 sm:px-10 lg:px-12 pb-6 sm:pb-10 lg:pb-12">
          {children}
        </div>
      </div>
    </div>
  );
};

export default Modal;
