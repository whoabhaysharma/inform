import { useState, useEffect } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
import { useToast } from './ui/Toast';
import Modal from './ui/Modal';
import { LABEL_FAINT, INPUT, MONO, BTN_PRIMARY } from './ui/styles';

const LimitRow = ({ targetUser }) => {
  const toast = useToast();
  // Initialised from the prop and deliberately NOT synced afterwards: the
  // parent keys this row on the values, so a changed limit remounts it with
  // fresh state. An effect copying props into state would also clobber an edit
  // in progress whenever an unrelated snapshot arrived.
  const [formLimit, setFormLimit] = useState(targetUser.formLimit ?? 0);
  const [requestLimit, setRequestLimit] = useState(targetUser.requestLimitPerForm ?? 0);
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const call = httpsCallable(functions, 'updateUserLimits');
      await call({
        targetUserId: targetUser.id,
        formLimit: Number(formLimit),
        requestLimitPerForm: Number(requestLimit),
      });
      toast.success(`Limits updated for ${targetUser.email || targetUser.id}.`);
    } catch (err) {
      toast.error(err?.message || 'Could not update limits.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={save}
      className="bg-white/[0.02] border border-white/5 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
    >
      <div className="min-w-0">
        <div className="text-sm font-bold break-all">{targetUser.email || 'No email'}</div>
        <div className={`${MONO} ${LABEL_FAINT} mt-1 break-all`}>{targetUser.id}</div>
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div>
          <label htmlFor={`fl-${targetUser.id}`} className={`${LABEL_FAINT} block mb-2`}>
            Forms
          </label>
          <input
            id={`fl-${targetUser.id}`}
            type="number"
            min="0"
            value={formLimit}
            onChange={(e) => setFormLimit(e.target.value)}
            className={`${INPUT} w-24 text-center`}
          />
        </div>
        <div>
          <label htmlFor={`rl-${targetUser.id}`} className={`${LABEL_FAINT} block mb-2`}>
            Subs / form
          </label>
          <input
            id={`rl-${targetUser.id}`}
            type="number"
            min="0"
            value={requestLimit}
            onChange={(e) => setRequestLimit(e.target.value)}
            className={`${INPUT} w-24 text-center`}
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className={`${BTN_PRIMARY} px-6 py-4 text-[11px] self-end sm:self-auto`}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
};

const AdminPanel = ({ open, onClose }) => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open) return undefined;
    // loading flag before subscribing to a query. This is a data-fetch
    // effect, which is what effects are for; the rule targets derived state.
        // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    const unsubscribe = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        setUsers(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      (err) => {
        console.error('Failed to load users', err);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Admin panel"
      subtitle="Manage user limits"
      size="max-w-5xl"
    >
      <div className="space-y-4">
        {loading && <p className={`${LABEL_FAINT} py-4`}>Loading users…</p>}
        {!loading && users.length === 0 && (
          <p className={`${LABEL_FAINT} py-4`}>No users yet</p>
        )}
        {users.map((u) => (
          <LimitRow key={`${u.id}:${u.formLimit}:${u.requestLimitPerForm}`} targetUser={u} />
        ))}
      </div>
    </Modal>
  );
};

export default AdminPanel;
