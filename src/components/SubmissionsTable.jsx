import { useState, useMemo, useId } from 'react';
import Modal from './ui/Modal';
import { useToast } from './ui/Toast';
import { LABEL, LABEL_FAINT, HINT, INPUT, BTN_SECONDARY, BTN_GHOST } from './ui/styles';
import { toMillis, formatTime, formatDate, displayValue } from '../lib/format';
import { buildCsv, downloadCsv, safeFilename } from '../lib/csv';

const STATUS_CONFIG = {
  queued: { dot: 'bg-neutral-500', text: 'text-neutral-500', label: 'Queued' },
  processing: { dot: 'bg-yellow-500', text: 'text-yellow-500', label: 'Processing' },
  completed: { dot: 'bg-green-500', text: 'text-green-500', label: 'Sent' },
  error: { dot: 'bg-red-500', text: 'text-red-500', label: 'Failed' },
  limited: { dot: 'bg-orange-500', text: 'text-orange-500', label: 'Limited' },
};

const PAGE_DEFAULT = 50;

function compareValues(a, b) {
  const aNum = typeof a === 'number' ? a : Number(a);
  const bNum = typeof b === 'number' ? b : Number(b);
  const bothNumeric =
    Number.isFinite(aNum) && Number.isFinite(bNum) && a !== '' && b !== '' && a != null && b != null;

  if (bothNumeric) return aNum - bNum;
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Presentational submissions table shared by the owner dashboard and the
 * read-only viewer.
 *
 * Extracted so both surfaces stay in sync. It owns only presentation: sorting,
 * searching, CSV export and client-side paging over the rows it is handed. The
 * owner passes Firestore rows; the viewer passes rows from the callable, and
 * `showDiagnostics` keeps internal error strings out of the viewer's copy.
 */
const SubmissionsTable = ({
  submissions = [],
  loading = false,
  loadingMore = false,
  hasMore = false,
  onLoadMore,
  emptyMessage = 'No submissions yet',
  exportFilename = 'submissions',
  showExport = true,
  showDiagnostics = false,
  toolbar = null,
  pageSize = PAGE_DEFAULT,
}) => {
  const toast = useToast();
  const searchId = useId();

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ key: 'timestamp', dir: 'desc' });
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const [detail, setDetail] = useState(null);

  // Column set is the union of keys across every loaded submission, so a form
  // whose fields changed over time still shows all of them.
  const columns = useMemo(
    () => Array.from(new Set(submissions.flatMap((s) => Object.keys(s.data || {})))),
    [submissions]
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const term = needle.length >= 2 ? needle : '';

    const filtered = term
      ? submissions.filter((row) => {
          const haystack = [
            row.status,
            ...columns.map((c) => displayValue(row.data?.[c])),
          ]
            .join(' ')
            .toLowerCase();
          return haystack.includes(term);
        })
      : submissions;

    const sorted = [...filtered].sort((a, b) => {
      let av;
      let bv;
      if (sort.key === 'timestamp') {
        av = toMillis(a.timestamp) ?? 0;
        bv = toMillis(b.timestamp) ?? 0;
      } else if (sort.key === 'status') {
        av = a.status || '';
        bv = b.status || '';
      } else {
        av = a.data?.[sort.key];
        bv = b.data?.[sort.key];
      }
      const result = compareValues(av, bv);
      return sort.dir === 'asc' ? result : -result;
    });

    return sorted;
  }, [submissions, columns, search, sort]);

  // Reset paging whenever the result set changes shape.
  const resetKey = `${search}|${sort.key}|${sort.dir}|${submissions.length}`;
  const [lastResetKey, setLastResetKey] = useState(resetKey);
  if (lastResetKey !== resetKey) {
    setLastResetKey(resetKey);
    setVisibleCount(pageSize);
  }

  const visible = rows.slice(0, visibleCount);
  const canPageLocally = rows.length > visibleCount;

  const toggleSort = (key) => {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'timestamp' ? 'desc' : 'asc' }
    );
  };

  const sortIndicator = (key) => {
    if (sort.key !== key) return '↕';
    return sort.dir === 'asc' ? '↑' : '↓';
  };

  const handleExport = () => {
    if (rows.length === 0) {
      toast.error('Nothing to export.');
      return;
    }
    downloadCsv(safeFilename(exportFilename), buildCsv(rows, columns));
    toast.success(`Exported ${rows.length} submission${rows.length === 1 ? '' : 's'}.`);
  };

  const renderCell = (value) => {
    if (value === null || value === undefined || value === '') {
      return <span className="text-neutral-700">—</span>;
    }
    if (typeof value === 'object') {
      return (
        <pre className="text-[11px] font-mono text-neutral-400 overflow-x-auto leading-relaxed whitespace-pre-wrap break-words custom-scrollbar">
          {JSON.stringify(value, null, 2)}
        </pre>
      );
    }
    return <span className="break-words">{String(value)}</span>;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <label htmlFor={searchId} className={`${LABEL} block mb-2`}>
            Search responses
          </label>
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by any value…"
            className={INPUT}
          />
        </div>

        {toolbar}

        {showExport && (
          <button
            type="button"
            onClick={handleExport}
            disabled={rows.length === 0}
            className={`${BTN_SECONDARY} px-6 py-4 text-[11px] whitespace-nowrap`}
          >
            Export CSV
          </button>
        )}
      </div>

      <p className={HINT} role="status">
        {loading
          ? 'Loading…'
          : `${rows.length} of ${submissions.length} shown${
              search.trim().length >= 2 ? ` · filtered by "${search.trim()}"` : ''
            }`}
      </p>

      <div className="custom-scrollbar overflow-x-auto border border-white/5 bg-[#0a0a0a] focus-within:border-white/15 transition-colors">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#0a0a0a]">
            <tr>
              {[
                { key: 'timestamp', label: 'Date & Time' },
                { key: 'status', label: 'Status' },
              ].map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={
                    sort.key === col.key
                      ? sort.dir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                  className="px-5 sm:px-6 py-4 border-b border-white/10 whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(col.key)}
                    className={`${LABEL_FAINT} inline-flex items-center gap-2 hover:text-white transition-colors`}
                  >
                    {col.label}
                    <span aria-hidden="true">{sortIndicator(col.key)}</span>
                  </button>
                </th>
              ))}

              {columns.map((col) => (
                <th
                  key={col}
                  scope="col"
                  aria-sort={
                    sort.key === col ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                  }
                  className="px-5 sm:px-6 py-4 border-b border-white/10 whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => toggleSort(col)}
                    className={`${LABEL_FAINT} inline-flex items-center gap-2 hover:text-white transition-colors`}
                  >
                    {col}
                    <span aria-hidden="true">{sortIndicator(col)}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-white/[0.03]">
            {visible.map((row) => {
              const config = STATUS_CONFIG[row.status] || STATUS_CONFIG.queued;
              const ms = toMillis(row.timestamp);

              return (
                <tr key={row.id} className="hover:bg-white/[0.02] transition-colors duration-150">
                  <td className="px-5 sm:px-6 py-5 align-top whitespace-nowrap">
                    {ms === null ? (
                      <span className="text-neutral-700">—</span>
                    ) : (
                      <>
                        <div className="text-xs font-mono font-bold text-white">
                          {formatTime(ms)}
                        </div>
                        <div className="text-[11px] font-mono text-neutral-600">
                          {formatDate(ms)}
                        </div>
                      </>
                    )}
                  </td>

                  <td className="px-5 sm:px-6 py-5 align-top">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${config.dot}`}
                        aria-hidden="true"
                      />
                      <span className={`${LABEL_FAINT} ${config.text} whitespace-nowrap`}>
                        {config.label}
                      </span>
                    </div>
                    {showDiagnostics && row.error && (
                      <p
                        className="mt-2 text-[11px] font-mono text-red-400/80 max-w-[16rem] break-words"
                        title={row.errorMessage || ''}
                      >
                        {row.error}
                      </p>
                    )}
                  </td>

                  {columns.map((col) => (
                    <td key={col} className="px-5 sm:px-6 py-5 align-top max-w-xs">
                      <button
                        type="button"
                        onClick={() => setDetail({ row, column: col })}
                        className="text-left text-xs text-neutral-400 hover:text-white transition-colors leading-relaxed break-words max-w-[18rem] line-clamp-3"
                      >
                        {renderCell(row.data?.[col])}
                      </button>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>

        {loading && (
          <div className="p-16 text-center">
            <p className={`${LABEL_FAINT} animate-pulse`}>Loading submissions…</p>
          </div>
        )}

        {!loading && rows.length === 0 && (
          <div className="p-16 text-center">
            <p className={`${LABEL_FAINT}`}>
              {search.trim().length >= 2
                ? 'No responses match that search.'
                : emptyMessage}
            </p>
            {search.trim().length >= 2 && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className={`${BTN_GHOST} mt-4 text-[11px]`}
              >
                Clear search
              </button>
            )}
          </div>
        )}
      </div>

      {canPageLocally && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + pageSize)}
            className={`${BTN_SECONDARY} px-8 py-4 text-[11px]`}
          >
            Show more ({rows.length - visibleCount} remaining)
          </button>
        </div>
      )}

      {onLoadMore && hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className={`${BTN_SECONDARY} px-8 py-4 text-[11px]`}
          >
            {loadingMore ? 'Loading…' : 'Load more from server'}
          </button>
        </div>
      )}

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title="Submission"
        subtitle={detail ? detail.column : undefined}
        size="max-w-3xl"
      >
        <pre className="text-xs text-neutral-300 whitespace-pre-wrap break-words bg-black/40 border border-white/10 p-4">
          {detail ? JSON.stringify(detail.row.data?.[detail.column], null, 2) : ''}
        </pre>
        {showDiagnostics && detail?.row?.errorMessage && (
          <p className="mt-4 text-[11px] font-mono text-red-400/80 break-words">
            {detail.row.errorMessage}
          </p>
        )}
      </Modal>
    </div>
  );
};

export default SubmissionsTable;
