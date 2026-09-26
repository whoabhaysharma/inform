import { useState, useEffect, useRef, useId } from 'react';
import { LABEL, HINT, INPUT, MONO } from './styles';

const useSaveState = (value, onSave) => {
  const [draft, setDraft] = useState(value ?? '');
  const [state, setState] = useState('idle'); // idle | saving | saved | error
  const committed = useRef(value ?? '');

  // Re-sync when the underlying document changes elsewhere.
  useEffect(() => {
    const next = value ?? '';
    if (next !== committed.current) {
      setDraft(next);
      committed.current = next;
    }
  }, [value]);

  const change = (next) => {
    setDraft(next);
    if (state === 'saved') setState('idle');
  };

  const commit = async () => {
    if (draft === committed.current) return;
    const previous = committed.current;
    committed.current = draft;
    setState('saving');
    try {
      await onSave(draft);
      setState('saved');
    } catch {
      // Roll the field back so the UI never claims a value that did not save.
      // Deliberately not re-thrown: this runs from an async onBlur handler, so
      // re-throwing would surface as an unhandled promise rejection rather than
      // anything the caller can catch. The error state is the signal, and the
      // caller is expected to report it (e.g. via a toast).
      committed.current = previous;
      setDraft(previous);
      setState('error');
    }
  };

  const cancel = () => {
    setDraft(committed.current);
    setState('idle');
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
      e.target.blur();
    }
  };

  return { draft, change, commit, cancel, state, onKeyDown };
};

const SaveIndicator = ({ state }) => {
  if (state === 'idle') return null;
  const tone = {
    saving: 'text-neutral-600',
    saved: 'text-green-500',
    error: 'text-red-500',
  }[state];
  const text = {
    saving: 'Saving…',
    saved: 'Saved',
    error: 'Not saved',
  }[state];

  return (
    <span className={`${MONO} ${tone} shrink-0`} role="status">
      {text}
    </span>
  );
};

/**
 * Text input that writes on blur instead of on every keystroke.
 *
 * The previous implementation called `updateDoc` inside `onChange`, which meant
 * one Firestore write per character typed: slow, billable, and it persisted
 * half-finished words if the modal was closed mid-edit.
 */
export const TextField = ({
  label,
  hint,
  value,
  onSave,
  placeholder,
  mono = false,
  upper = false,
  type = 'text',
  autoComplete,
  maxLength,
  inputRef,
}) => {
  const id = useId();
  const hintId = `${id}-hint`;
  const { draft, change, commit, state, onKeyDown } = useSaveState(value, onSave);
  const localRef = useRef(null);
  const ref = inputRef || localRef;

  return (
    <div>
      {label && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor={id} className={LABEL}>
            {label}
          </label>
          <SaveIndicator state={state} />
        </div>
      )}
      {hint && (
        <p id={hintId} className={`${HINT} mb-3`}>
          {hint}
        </p>
      )}
      <input
        id={id}
        ref={ref}
        type={type}
        autoComplete={autoComplete}
        maxLength={maxLength}
        value={draft}
        placeholder={placeholder}
        aria-describedby={hint ? hintId : undefined}
        onChange={(e) => change(upper ? e.target.value.toUpperCase() : e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className={`${INPUT} ${mono ? 'font-mono' : ''} ${
          upper ? 'font-bold tracking-widest uppercase' : ''
        }`}
      />
    </div>
  );
};

/**
 * Plain controlled input for use inside a form that is submitted explicitly.
 * Unlike `TextField` this writes nothing on its own — the parent owns the value.
 */
export const PlainField = ({
  label,
  value,
  onChange,
  placeholder,
  hint,
  mono = false,
  type = 'text',
  autoComplete,
  maxLength,
  id: providedId,
}) => {
  const generatedId = useId();
  const id = providedId || generatedId;
  const hintId = `${id}-hint`;

  return (
    <div>
      {label && (
        <label htmlFor={id} className={`${LABEL} block mb-2`}>
          {label}
        </label>
      )}
      {hint && (
        <p id={hintId} className={`${HINT} mb-3`}>
          {hint}
        </p>
      )}
      <input
        id={id}
        type={type}
        autoComplete={autoComplete}
        maxLength={maxLength}
        value={value}
        placeholder={placeholder}
        aria-describedby={hint ? hintId : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} ${mono ? 'font-mono' : ''}`}
      />
    </div>
  );
};

/** Same save-on-blur behaviour for a dropdown. */
export const SelectField = ({ label, value, onSave, options, className = '' }) => {
  const id = useId();
  const { draft, change, commit, state, onKeyDown } = useSaveState(value, onSave);

  return (
    <div>
      {label && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <label htmlFor={id} className={LABEL}>
            {label}
          </label>
          <SaveIndicator state={state} />
        </div>
      )}
      <select
        id={id}
        value={draft}
        onChange={(e) => change(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className={`${INPUT} appearance-none cursor-pointer ${className}`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
};

export default TextField;
