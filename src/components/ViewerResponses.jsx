import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { getViewerToken, clearViewerToken, isSessionError } from '../viewerSession';
import SubmissionsTable from './SubmissionsTable';
import { LABEL, LABEL_FAINT, BTN_GHOST } from './ui/styles';

const monthOptions = () => {
  const out = [{ value: 'all', label: 'All time' }];
  for (let i = 0; i < 12; i += 1) {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    out.push({
      value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString([], { month: 'long', year: 'numeric' }),
    });
  }
  return out;
};

const ViewerResponses = () => {
  const { formId } = useParams();
  const navigate = useNavigate();

  const [meta, setMeta] = useState(null);
  const [rows, setRows] = useState([]);
  const [month, setMonth] = useState('all');
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const toLogin = useCallback(
    (message) => {
      clearViewerToken(formId);
      navigate(`/viewer/${formId}/login`, {
        replace: true,
        state: message ? { message } : undefined,
      });
    },
    [formId, navigate]
  );

  const load = useCallback(
    async (nextCursor, append) => {
      const token = getViewerToken(formId);
      if (!token) {
        toLogin();
        return;
      }

      append ? setLoadingMore(true) : setLoading(true);
      setError('');

      try {
        const call = httpsCallable(functions, 'viewerGetResponses');
        const { data } = await call({ token, month, cursor: nextCursor ?? undefined });

        setRows((prev) => (append ? [...prev, ...data.rows] : data.rows));
        setCursor(data.nextCursor);
        setHasMore(Boolean(data.hasMore));
      } catch (err) {
        if (isSessionError(err)) {
          toLogin(err?.message);
          return;
        }
        setError(err?.message || 'Could not load submissions.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [formId, month, toLogin]
  );

  useEffect(() => {
    const token = getViewerToken(formId);
    if (!token) {
      toLogin();
      return undefined;
    }

    let cancelled = false;

    (async () => {
      try {
        const call = httpsCallable(functions, 'viewerGetFormMeta');
        const { data } = await call({ token });
        if (!cancelled) setMeta(data);
      } catch (err) {
        if (cancelled) return;
        if (isSessionError(err)) toLogin(err?.message);
        else setError(err?.message || 'Could not load this form.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [formId, toLogin]);

  // A filter change restarts paging; the cursor comes back from the response.
  useEffect(() => {
    // data fetch; load() updates its own loading state asynchronously.
        // eslint-disable-next-line react-hooks/set-state-in-effect
    load(null, false);
  }, [month, load]);

  return (
    <div className="min-h-screen bg-black text-white selection:bg-white selection:text-black font-sans antialiased">
      <nav className="px-6 sm:px-8 lg:px-12 py-6 sm:py-8 flex flex-wrap justify-between items-center gap-4 border-b border-white/5">
        <div className="flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-white rotate-45 flex items-center justify-center">
            <div className="w-1.5 h-1.5 bg-white rounded-full" />
          </div>
          <div className="font-black tracking-[0.3em] text-sm uppercase italic">Inform</div>
        </div>

        <div className="flex items-center gap-6 sm:gap-10">
          <span className={`${LABEL_FAINT} border border-white/10 px-3 py-2`}>Read only</span>
          <div className="flex flex-col items-end">
            <span className="text-[11px] font-bold break-all max-w-[10rem] sm:max-w-none text-right">
              {meta?.username || 'Viewer'}
            </span>
            <button type="button" onClick={() => toLogin('Signed out.')} className={`${BTN_GHOST} text-[11px] mt-1`}>
              Sign out
            </button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12 py-10 sm:py-16">
        <header className="mb-8 sm:mb-10">
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tighter break-words">
            {meta?.formName || 'Submissions'}
          </h2>
          <p className={`${LABEL} text-neutral-500 mt-3`}>
            {meta
              ? `${meta.submissionCount.toLocaleString()} total submission${
                  meta.submissionCount === 1 ? '' : 's'
                }${meta.label ? ` · ${meta.label}` : ''}`
              : 'Loading…'}
          </p>
        </header>

        {error && (
          <div className="border border-red-500/30 bg-red-500/5 p-4 mb-6" role="alert">
            <p className={`${LABEL} text-red-400`}>{error}</p>
          </div>
        )}

        <SubmissionsTable
          submissions={rows}
          loading={loading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          onLoadMore={() => load(cursor, true)}
          exportFilename={`${meta?.formName || 'submissions'}-responses`}
          emptyMessage="No submissions for this period"
          toolbar={
            <div className="sm:w-56">
              <label htmlFor="viewer-month-filter" className={`${LABEL} block mb-2`}>
                Period
              </label>
              <select
                id="viewer-month-filter"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="bg-black border border-white/10 rounded-sm px-4 py-4 text-[11px] font-black uppercase tracking-[0.15em] text-white outline-none focus:border-white transition-all appearance-none cursor-pointer w-full"
              >
                {monthOptions().map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          }
        />
      </main>
    </div>
  );
};

export default ViewerResponses;
