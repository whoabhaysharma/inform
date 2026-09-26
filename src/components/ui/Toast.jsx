import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { LABEL } from './styles';

const ToastContext = createContext(null);

const TONE = {
  success: 'border-green-500/30 bg-green-500/10 text-green-300',
  error: 'border-red-500/30 bg-red-500/10 text-red-300',
  info: 'border-white/10 bg-white/[0.04] text-neutral-200',
};

let nextId = 0;

/**
 * Lightweight toast notifications, replacing the native `alert()` calls.
 * `alert()` is modal, unstyled and interrupts flow, which is a poor fit for
 * confirming routine success.
 */
export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback(
    (message, tone = 'info', duration = 4000) => {
      nextId += 1;
      const id = nextId;
      setToasts((prev) => [...prev, { id, message, tone }]);
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), duration)
      );
      return id;
    },
    [dismiss]
  );

  const value = useMemo(
    () => ({
      push,
      dismiss,
      success: (m) => push(m, 'success'),
      error: (m) => push(m, 'error', 6000),
      info: (m) => push(m, 'info'),
    }),
    [push, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="fixed bottom-4 right-4 z-[2000] flex flex-col gap-2 w-[min(24rem,calc(100vw-2rem))]"
        role="status"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`flex items-start gap-4 border px-5 py-4 shadow-2xl ${TONE[toast.tone] || TONE.info}`}
          >
            <span className={`${LABEL} flex-1 leading-relaxed break-words`}>
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-current opacity-60 hover:opacity-100 transition-opacity text-lg leading-none"
            >
              <span aria-hidden="true">&times;</span>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

// Exported alongside the provider on purpose: a component file that also
// exports its own consumer hook is a normal pattern, and splitting them would
// only add indirection for a single-use hook.
export function useToast() { // eslint-disable-line react-refresh/only-export-components
  const ctx = useContext(ToastContext);
  if (!ctx) {
    // Rendering outside the provider should not crash the page.
    return { push: () => {}, dismiss: () => {}, success: () => {}, error: () => {}, info: () => {} };
  }
  return ctx;
}
