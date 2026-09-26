import { useState, useEffect, useRef, useCallback } from 'react';
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  getDocs,
} from 'firebase/firestore';
import { db } from '../firebase';

const DEFAULT_PAGE_SIZE = 50;

function buildQuery(formId, month, cursorDoc, pageSize) {
  const constraints = [
    where('formId', '==', formId),
    orderBy('timestamp', 'desc'),
  ];

  if (month && month !== 'all') {
    const match = /^(\d{4})-(\d{2})$/.exec(month);
    if (match) {
      const year = Number(match[1]);
      const monthIndex = Number(match[2]);
      constraints.push(where('timestamp', '>=', new Date(year, monthIndex - 1, 1)));
      constraints.push(
        where('timestamp', '<=', new Date(year, monthIndex, 0, 23, 59, 59, 999))
      );
    }
  }

  if (cursorDoc) constraints.push(startAfter(cursorDoc));

  return query(collection(db, 'submissions'), ...constraints, limit(pageSize));
}

const toRow = (doc) => ({ id: doc.id, ...doc.data() });

/**
 * Paged, live-updating submissions for a single form.
 *
 * The previous implementation queried with `limit(PAGE_SIZE)` and nothing else,
 * so a form with more than 50 responses silently hid everything past the
 * first page. This keeps a live listener on page one (so new submissions still
 * appear without a refresh) and exposes an explicit `loadMore` for subsequent
 * pages, since `onSnapshot` cursor paging would otherwise fight the listener.
 */
export function useFormSubmissions({ formId, month = 'all', pageSize = DEFAULT_PAGE_SIZE }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(null);
  const cursorRef = useRef(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!formId) {
      // to a query and resetting its cursor/loading state on change.
          // eslint-disable-next-line react-hooks/set-state-in-effect
      setRows([]);
      setHasMore(false);
      return undefined;
    }

    setLoading(true);
    setError(null);
    setRows([]);
    setHasMore(false);
    cursorRef.current = null;

    const unsubscribe = onSnapshot(
      buildQuery(formId, month, null, pageSize),
      (snapshot) => {
        // A live update invalidates any cursor we were paging with, so page one
        // is authoritative and later pages are dropped back to the first page.
        cursorRef.current = snapshot.docs.length
          ? snapshot.docs[snapshot.docs.length - 1]
          : null;
        setHasMore(snapshot.docs.length === pageSize);
        setRows(snapshot.docs.map(toRow));
        setLoading(false);
      },
      (err) => {
        setError(err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [formId, month, pageSize, reloadToken]);

  const loadMore = useCallback(async () => {
    if (!formId || !cursorRef.current) return;

    setLoadingMore(true);
    try {
      const snapshot = await getDocs(
        buildQuery(formId, month, cursorRef.current, pageSize)
      );
      if (snapshot.docs.length) {
        cursorRef.current = snapshot.docs[snapshot.docs.length - 1];
      }
      setHasMore(snapshot.docs.length === pageSize);
      setRows((prev) => [...prev, ...snapshot.docs.map(toRow)]);
    } catch (err) {
      setError(err);
    } finally {
      setLoadingMore(false);
    }
  }, [formId, month, pageSize]);

  const retry = useCallback(() => {
    setError(null);
    setReloadToken((n) => n + 1);
  }, []);

  return { rows, loading, loadingMore, hasMore, loadMore, error, retry };
}

export default useFormSubmissions;
