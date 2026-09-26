import { useState, useEffect } from 'react';
import { signOut } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, query, where, orderBy, doc, getDoc, setDoc, deleteDoc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions, trackEvent, trackClientError } from '../firebase';

import { useToast } from './ui/Toast';
import Modal from './ui/Modal';
import FormCard from './FormCard';
import SettingsModal from './SettingsModal';
import CreateFormModal from './CreateFormModal';
import AdminPanel from './AdminPanel';
import SubmissionsTable from './SubmissionsTable';
import useFormSubmissions from '../hooks/useFormSubmissions';

import { LABEL, LABEL_FAINT, HINT, BTN_PRIMARY, BTN_SECONDARY, BTN_GHOST, CARD } from './ui/styles';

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

const Spinner = () => (
  <div className="min-h-screen bg-black flex items-center justify-center">
    <div className="relative">
      <div className="w-10 h-10 border-2 border-white rotate-45 flex items-center justify-center animate-pulse">
        <div className="w-2.5 h-2.5 bg-white rounded-full" />
      </div>
    </div>
  </div>
);

const StatCard = ({ label, value, hint }) => (
  <div className={`${CARD} p-5 sm:p-6`}>
    <p className={`${LABEL_FAINT}`}>{label}</p>
    <p className="text-2xl sm:text-3xl font-bold mt-2">{value}</p>
    {hint && <p className={`${LABEL_FAINT} mt-1`}>{hint}</p>}
  </div>
);

const Dashboard = () => {
  const toast = useToast();

  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [booting, setBooting] = useState(true);
  const [authError, setAuthError] = useState(null);

  const [forms, setForms] = useState([]);
  const [formsLoading, setFormsLoading] = useState(true);
  const [formsError, setFormsError] = useState(null);

  const [isAdmin, setIsAdmin] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const [viewing, setViewing] = useState(null);
  const [settingsFor, setSettingsFor] = useState(null);
  const [month, setMonth] = useState('all');

  // Auth + profile bootstrap.
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      if (!u) {
        setUser(null);
        setProfile(null);
        setBooting(false);
        return;
      }
      setUser(u);

      try {
        const userRef = doc(db, 'users', u.uid);
        const userDoc = await getDoc(userRef);
        if (userDoc.exists()) {
          setProfile(userDoc.data());
        } else {
          // New accounts start at zero; an admin raises the limits.
          const initial = {
            uid: u.uid,
            email: u.email,
            formLimit: 0,
            requestLimitPerForm: 0,
          };
          await setDoc(userRef, initial);
          setProfile(initial);
        }
        setAuthError(null);
      } catch (err) {
        console.error('Failed to load profile', err);
        setAuthError(err);
      } finally {
        setBooting(false);
      }

      try {
        const tokenResult = await u.getIdTokenResult();
        let admin = !!tokenResult.claims.admin;

        const sync = httpsCallable(functions, 'syncAdminClaim');
        const res = await sync();
        if (res.data.adminClaimSet && !admin) {
          const refreshed = await u.getIdTokenResult(true);
          admin = !!refreshed.claims.admin;
        }
        setIsAdmin(admin);
      } catch (err) {
        console.error('Failed to verify admin status', err);
      }
    });

    return () => unsubscribe();
  }, []);

  // Forms list, with a real error state so a failed query is never silent.
  useEffect(() => {
    if (!user) {
      // and flagging a query's state is fetch bookkeeping, not derived state.
          // eslint-disable-next-line react-hooks/set-state-in-effect
      setForms([]);
      setFormsLoading(false);
      return undefined;
    }

    setFormsLoading(true);
    setFormsError(null);

    const q = query(
      collection(db, 'forms'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setForms(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
        setFormsLoading(false);
      },
      (err) => {
        console.error('Failed to load forms', err);
        trackClientError('forms_query_failed', err?.message);
        setFormsError(err);
        setFormsLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const {
    rows: submissions,
    loading: subsLoading,
    loadingMore: subsLoadingMore,
    hasMore: subsHasMore,
    loadMore,
    error: subsError,
    retry: retrySubs,
  } = useFormSubmissions({ formId: viewing?.id, month });

  useEffect(() => {
    // period filter when a different form is opened.
        // eslint-disable-next-line react-hooks/set-state-in-effect
    setMonth('all');
  }, [viewing?.id]);

  const openSettings = (form, focus = 'top') => {
    setSettingsFor(form);
    // "Share access" jumps straight to the credential section.
    if (focus === 'share') {
      requestAnimationFrame(() => {
        document.getElementById('shared-access')?.scrollIntoView({ block: 'start' });
      });
    }
  };

  const deleteForm = async (form) => {
    // Typed confirmation, not a yes/no. Deleting a form orphans its
    // submissions permanently — the rules read the parent form to authorise
    // access, so once the parent is gone those rows can never be read again.
    // That makes this worth being deliberate about rather than reflexive.
    const typed = window.prompt(
      `Delete "${form.name || 'Untitled form'}"?\n\n` +
        `It has ${(form.submissionCount || 0).toLocaleString()} stored submission(s), ` +
        'which become permanently unreadable. Anyone you shared it with loses access ' +
        'immediately.\n\nType the form name to confirm.'
    );

    if (typed === null) return; // cancelled
    if (typed.trim() !== (form.name || '').trim()) {
      toast.error('Name did not match. Nothing was deleted.');
      return;
    }

    try {
      await deleteDoc(doc(db, 'forms', form.id));
      toast.success(`"${form.name || 'Untitled form'}" deleted.`);
    } catch (err) {
      toast.error(err?.message || 'Could not delete the form.');
    }
  };

  if (booting) return <Spinner />;

  if (!user) return <Spinner />;

  if (authError) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-6 p-6 text-center">
        <h1 className="text-2xl font-bold">Could not load your account</h1>
        <p className={`${HINT} max-w-md`}>
          {authError.message || 'Your profile could not be read from the database.'}
        </p>
        <button type="button" onClick={() => window.location.reload()} className={`${BTN_SECONDARY} px-8 py-4 text-[11px]`}>
          Reload
        </button>
      </div>
    );
  }

  if (!profile) return <Spinner />;

  const totalSubmissions = forms.reduce((sum, f) => sum + (f.submissionCount || 0), 0);
  const perForm = profile.requestLimitPerForm || 0;
  const capacity = perForm * forms.length;
  const usagePct = capacity > 0 ? Math.min((totalSubmissions / capacity) * 100, 100) : 0;
  const atFormLimit = forms.length >= (profile.formLimit || 0);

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
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className={`${BTN_SECONDARY} px-5 sm:px-6 py-3 text-[11px]`}
            >
              Admin
            </button>
          )}
          <div className="flex flex-col items-end">
            <span className="text-[11px] font-bold break-all max-w-[12rem] sm:max-w-none text-right">
              {user.email}
            </span>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className={`${BTN_GHOST} text-[11px] mt-1`}
            >
              Log out
            </button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-6 sm:px-8 lg:px-12 py-12 sm:py-16 lg:py-20">
        <header className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-6 mb-10 sm:mb-16">
          <div>
            <h2 className="text-4xl sm:text-5xl font-bold tracking-tighter">Forms</h2>
            <p className={`${LABEL} text-neutral-500 mt-3`}>
              Using {forms.length} of {profile.formLimit || 0} forms
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className={`${BTN_PRIMARY} px-8 sm:px-10 py-4 sm:py-5 text-[11px] self-start sm:self-auto`}
          >
            + New form
          </button>
        </header>

        <section className="mb-10 sm:mb-14 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
          <StatCard label="Total forms" value={forms.length} hint={atFormLimit ? 'Limit reached' : null} />
          <StatCard label="Total submissions" value={totalSubmissions.toLocaleString()} />
          <StatCard label="Overall utilisation" hint="Across all forms" value={`${usagePct.toFixed(1)}%`} />
        </section>

        {formsError && (
          <div className={`${CARD} border-red-500/30 p-5 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
            <p className={`${LABEL} text-red-400`}>
              {formsError.message || 'Your forms could not be loaded.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={`${BTN_SECONDARY} px-6 py-3 text-[11px] self-start`}
            >
              Retry
            </button>
          </div>
        )}

        {formsLoading && (
          <p className={`${LABEL_FAINT} py-10 text-center`}>Loading your forms…</p>
        )}

        {!formsLoading && !formsError && (
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
            {forms.map((form) => (
              <FormCard
                key={form.id}
                form={form}
                requestLimit={perForm}
                onView={() => {
                  setViewing(form);
                  trackEvent('submissions_view_opened', { form_id: form.id });
                }}
                onSettings={() => openSettings(form)}
                onShare={() => openSettings(form, 'share')}
                onDelete={() => deleteForm(form)}
              />
            ))}

            {forms.length === 0 && (
              <div className="col-span-full py-20 sm:py-28 border border-dashed border-white/5 flex flex-col items-center justify-center text-center px-6">
                <p className={`${LABEL_FAINT} mb-6`}>
                  {atFormLimit
                    ? 'You have reached your form limit'
                    : 'No forms yet'}
                </p>
                <p className={`${HINT} max-w-sm mb-8`}>
                  {atFormLimit
                    ? 'Ask an admin to raise your form limit, then create your first form.'
                    : 'Create a form to get an endpoint URL you can drop into your website.'}
                </p>
                <button
                  type="button"
                  onClick={() => setCreateOpen(true)}
                  disabled={atFormLimit}
                  className={`${BTN_SECONDARY} px-8 py-4 text-[11px]`}
                >
                  {atFormLimit ? 'Limit reached' : 'Create your first form'}
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Submissions */}
      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title="Submissions"
        subtitle={viewing?.name}
        size="max-w-7xl"
        height
      >
        {subsError && (
          <div className="border border-red-500/30 bg-red-500/5 p-4 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className={`${LABEL} text-red-400`}>
              {subsError.message || 'Submissions could not be loaded.'}
            </p>
            <button type="button" onClick={retrySubs} className={`${BTN_SECONDARY} px-5 py-2 text-[11px] self-start`}>
              Retry
            </button>
          </div>
        )}

        <SubmissionsTable
          submissions={submissions}
          loading={subsLoading}
          loadingMore={subsLoadingMore}
          hasMore={subsHasMore}
          onLoadMore={loadMore}
          exportFilename={`${viewing?.name || 'submissions'}-responses`}
          showDiagnostics
          emptyMessage="No submissions yet"
          toolbar={
            <div className="sm:w-56">
              <label htmlFor="owner-month-filter" className={`${LABEL} block mb-2`}>
                Period
              </label>
              <select
                id="owner-month-filter"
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
      </Modal>

      {settingsFor && (
        <SettingsModal form={settingsFor} onClose={() => setSettingsFor(null)} />
      )}

      <CreateFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        user={user}
        profile={profile}
      />

      {isAdmin && <AdminPanel open={adminOpen} onClose={() => setAdminOpen(false)} />}
    </div>
  );
};

export default Dashboard;
