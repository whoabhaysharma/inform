/**
 * Small formatting helpers shared by the owner dashboard and the viewer pages.
 *
 * Submission timestamps arrive in three different shapes depending on the path:
 * a Firestore `Timestamp` (owner dashboard reads documents directly), a plain
 * epoch number (the viewer callables serialise to millis), or a legacy object
 * with a `seconds` field. Normalising here keeps the table component simple.
 */

export function toMillis(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') {
    const d = value.toDate();
    return d instanceof Date ? d.getTime() : null;
  }
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return null;
}

export function formatTime(ms) {
  if (ms === null) return '—';
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDate(ms) {
  if (ms === null) return '';
  return new Date(ms).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(ms) {
  if (ms === null) return '—';
  return `${formatDate(ms)} ${formatTime(ms)}`;
}

/** "3 days ago" style label used for last-used / created timestamps. */
export function formatRelative(ms) {
  if (ms === null) return null;
  const diff = Date.now() - ms;
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < minute) return 'just now';
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)}d ago`;
  return formatDate(ms);
}

/**
 * Renders any submitted value as displayable text. Objects are stringified so a
 * table cell never renders "[object Object]".
 */
export function displayValue(value) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}
