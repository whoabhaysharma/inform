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
          height ? 'h-[85vh] flex flex-col' : 'max-h-[90vh] overflow-y-auto'
        } custom-scrollbar relative bg-[#0a0a0a] border border-white/5 shadow-2xl p-6 sm:p-10 lg:p-12`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className={`${BTN_GHOST} absolute top-5 right-5 sm:top-8 sm:right-8 text-3xl font-light leading-none`}
        >
          <span aria-hidden="true">&times;</span>
        </button>

        {(title || subtitle) && (
          <header className="mb-8 sm:mb-12 pr-10">
            {title && (
              <h2 id={labelledBy} className="text-2xl sm:text-3xl font-bold tracking-tighter">
                {title}
              </h2>
            )}
            {subtitle && <p className={`${LABEL} text-neutral-500 mt-2`}>{subtitle}</p>}
          </header>
        )}

        {children}
      </div>
    </div>
  );
};

export default Modal;
