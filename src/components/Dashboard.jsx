import React, { useState, useEffect } from 'react';
import { auth, db, functions, trackEvent, trackClientError } from '../firebase';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  addDoc, 
  doc, 
  getDoc, 
  setDoc, 
  onSnapshot, 
  updateDoc, 
  orderBy, 
  limit, 
  startAfter 
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

const PAGE_SIZE = 50;

const Dashboard = () => {
  const [user, setUser] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [forms, setForms] = useState([]);
  const [formName, setFormName] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const [selectedForm, setSelectedForm] = useState(null);
  const [settingsForm, setSettingsForm] = useState(null);

  const [submissions, setSubmissions] = useState([]);
  const [lastDoc, setLastDoc] = useState(null);
  const [emailInput, setEmailInput] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [selectedSubmission, setSelectedSubmission] = useState(null);

  const [isAdmin, setIsAdmin] = useState(false);
  const [allUsers, setAllUsers] = useState([]);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        const userRef = doc(db, 'users', u.uid);
        const userDoc = await getDoc(userRef);
        if (userDoc.exists()) {
          setUserProfile(userDoc.data());
        } else {
          // Default limits for new users, admins can edit this in Firestore
          const initialProfile = {
            uid: u.uid,
            email: u.email,
            formLimit: 0,
            requestLimitPerForm: 0
          };
          await setDoc(userRef, initialProfile);
          setUserProfile(initialProfile);
        }

        // Sync and Check Admin Claim
        try {
          const idTokenResult = await u.getIdTokenResult();
          if (idTokenResult.claims.admin) {
            setIsAdmin(true);
          }

          const syncClaim = httpsCallable(functions, 'syncAdminClaim');
          const res = await syncClaim();
          
          if (res.data.adminClaimSet && !idTokenResult.claims.admin) {
            // Force refresh token if the claim was just set
            const refreshedToken = await u.getIdTokenResult(true);
            setIsAdmin(!!refreshedToken.claims.admin);
          }
        } catch (err) {
          console.error("Failed to verify admin status", err);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user) {
      const q = query(collection(db, 'forms'), where('userId', '==', user.uid), orderBy('createdAt', 'desc'));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        setForms(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      });
      return () => unsubscribe();
    }
  }, [user]);

  useEffect(() => {
    if (settingsForm) {
      const updated = forms.find(f => f.id === settingsForm.id);
      if (updated) setSettingsForm(updated);
    }
  }, [forms, settingsForm?.id]);

  useEffect(() => {
    if (selectedForm) {
      let q = query(
        collection(db, 'submissions'),
        where('formId', '==', selectedForm.id),
        orderBy('timestamp', 'desc')
      );

      if (selectedMonth !== 'all') {
        const [year, month] = selectedMonth.split('-').map(Number);
        const startDate = new Date(year, month - 1, 1);
        const endDate = new Date(year, month, 0, 23, 59, 59, 999);
        q = query(q, where('timestamp', '>=', startDate), where('timestamp', '<=', endDate));
      }

      const qWithLimit = query(q, limit(PAGE_SIZE));

      const unsubscribe = onSnapshot(qWithLimit, (snapshot) => {
        setSubmissions(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      });
      return () => unsubscribe();
    }
  }, [selectedForm, selectedMonth]);

  const createForm = async (e) => {
    e.preventDefault();
    if (forms.length >= (userProfile?.formLimit || 0)) {
      alert(`You have reached your limit of ${userProfile?.formLimit} forms. Contact admin to increase.`);
      return;
    }
    if (!formName.trim()) return;
    await addDoc(collection(db, 'forms'), {
      name: formName,
      userId: user.uid,
      userEmail: user.email,
      createdAt: new Date().toISOString(),
      submissionCount: 0,
      recipientEmails: [],
      emailSubject: ''
    });
    trackEvent('form_created', { name_length: formName.length });
    setFormName('');
    setIsCreateModalOpen(false);
  };

  const addEmail = async (form) => {
    const emails = form.recipientEmails || [];
    if (!emailInput.trim()) return;
    if (!emails.includes(emailInput.trim())) {
      await updateDoc(doc(db, 'forms', form.id), { recipientEmails: [...emails, emailInput.trim()] });
      trackEvent('recipient_email_added', { form_id: form.id });
    }
    setEmailInput('');
  };

  useEffect(() => {
    if (isAdmin && isAdminModalOpen) {
      const q = query(collection(db, 'users'));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        setAllUsers(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      });
      return () => unsubscribe();
    }
  }, [isAdmin, isAdminModalOpen]);

  const updateLimits = async (targetUserId, newFormLimit, newReqLimit) => {
    try {
      const updateLimitsCall = httpsCallable(functions, 'updateUserLimits');
      await updateLimitsCall({ targetUserId, formLimit: newFormLimit, requestLimitPerForm: newReqLimit });
      alert("Limits updated successfully.");
      trackEvent('admin_limits_updated', { target_user: targetUserId });
    } catch (err) {
      console.error("Failed to update limits", err);
      alert("Failed to update limits");
      trackClientError('admin_limits_update_failed', err?.message);
    }
  };

  if (!user || !userProfile) return null;

  const totalSubmissions = forms.reduce((sum, form) => sum + (form.submissionCount || 0), 0);
  const totalCapacity = (userProfile.requestLimitPerForm || 0) * forms.length;
  const usagePct = totalCapacity > 0 ? Math.min((totalSubmissions / totalCapacity) * 100, 100) : 0;

  return (
    <div className="min-h-screen bg-black text-white selection:bg-white selection:text-black font-sans antialiased">
      <nav className="px-12 py-10 flex justify-between items-center border-b border-white/5">
        <div className="flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-white rotate-45 flex items-center justify-center">
            <div className="w-1.5 h-1.5 bg-white rounded-full"></div>
          </div>
          <div className="font-black tracking-[0.4em] text-sm text-white uppercase italic">Inform</div>
        </div>
        <div className="flex items-center gap-12">
          {isAdmin && (
            <button
              onClick={() => setIsAdminModalOpen(true)}
              className="px-6 py-2 border border-white/20 rounded-full text-[9px] font-black tracking-[0.3em] hover:bg-white hover:text-black transition-all uppercase"
            >
              Admin Panel
            </button>
          )}
          <div className="flex flex-col items-end">
            <span className="text-white text-[10px] font-bold tracking-tight">{user.email}</span>
            <button onClick={() => signOut(auth)} className="text-neutral-600 hover:text-red-500 text-[8px] font-black tracking-widest uppercase transition-colors mt-1">Logout</button>
          </div>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-12 py-24">
        <header className="flex justify-between items-end mb-24">
          <div>
            <h2 className="text-5xl font-bold tracking-tighter text-white">Forms</h2>
            <p className="text-neutral-500 mt-4 text-xs font-medium tracking-wide uppercase">Using {forms.length} of {userProfile.formLimit} forms</p>
          </div>
          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="bg-white text-black px-12 py-5 font-black uppercase tracking-[0.3em] text-[10px] hover:bg-neutral-200 transition-all active:scale-95"
          >
            + Create New Form
          </button>
        </header>

        <section className="mb-14 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="border border-white/10 p-6 bg-white/[0.01]">
            <p className="text-[9px] uppercase tracking-[0.3em] text-neutral-500 font-black">Total Forms</p>
            <p className="text-3xl font-bold mt-3">{forms.length}</p>
          </div>
          <div className="border border-white/10 p-6 bg-white/[0.01]">
            <p className="text-[9px] uppercase tracking-[0.3em] text-neutral-500 font-black">Total Submissions</p>
            <p className="text-3xl font-bold mt-3">{totalSubmissions.toLocaleString()}</p>
          </div>
          <div className="border border-white/10 p-6 bg-white/[0.01]">
            <p className="text-[9px] uppercase tracking-[0.3em] text-neutral-500 font-black">Overall Utilization</p>
            <p className="text-3xl font-bold mt-3">{usagePct.toFixed(1)}%</p>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {forms.map(form => {
            const reqLimit = userProfile.requestLimitPerForm || 0;
            const progress = reqLimit > 0 ? (form.submissionCount / reqLimit) * 100 : 0;
            return (
              <div key={form.id} className="bg-[#0a0a0a] border border-white/5 p-10 flex flex-col gap-10 hover:border-white/20 transition-all group relative overflow-hidden">
                <div className="flex justify-between items-start">
                  <h3 className="text-xl font-bold tracking-tight text-white group-hover:translate-x-1 transition-transform">{form.name}</h3>
                </div>
                <div>
                  <div className="flex justify-between items-end mb-4">
                    <span className="text-4xl font-bold text-white tracking-tighter">{form.submissionCount.toLocaleString()}</span>
                    <span className="text-[9px] font-black text-neutral-600 tracking-[0.2em] uppercase">/ {reqLimit.toLocaleString()} Submissions</span>
                  </div>
                  <div className="h-[1px] bg-white/10 rounded-full overflow-hidden">
                    <div className="h-full bg-white transition-all duration-1000 ease-out" style={{ width: `${Math.min(progress, 100)}%` }}></div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <button
                    onClick={() => { setSelectedForm(form); setSubmissions([]); setLastDoc(null); trackEvent('submissions_view_opened', { form_id: form.id }); }}
                    className="py-4 border border-white/5 text-[9px] font-black tracking-[0.3em] uppercase hover:bg-white hover:text-black hover:border-white transition-all"
                  >
                    View Submissions
                  </button>
                  <button
                    onClick={() => setSettingsForm(form)}
                    className="py-4 bg-white/5 text-[9px] font-black tracking-[0.3em] uppercase hover:bg-white/10 transition-all"
                  >
                    Settings
                  </button>
                </div>
              </div>
            );
          })}
          {forms.length === 0 && (
            <div className="col-span-full py-32 border border-dashed border-white/5 flex flex-col items-center justify-center group hover:bg-white/[0.01] transition-colors">
              <p className="text-neutral-600 text-[10px] font-black tracking-[0.4em] uppercase mb-10">No forms yet</p>
              <button onClick={() => setIsCreateModalOpen(true)} className="px-10 py-4 border border-white/10 text-[10px] font-black tracking-[0.2em] uppercase hover:border-white transition-all">Create Your First Form</button>
            </div>
          )}
        </section>
      </main>

      {/* Settings Modal */}
      {settingsForm && (
        <div className="fixed inset-0 bg-black/98 flex items-center justify-center backdrop-blur-3xl z-[1000] p-6">
          <div className="bg-[#0a0a0a] p-16 w-full max-w-2xl border border-white/5 shadow-2xl relative max-h-[90vh] overflow-y-auto custom-scrollbar">
            <button onClick={() => setSettingsForm(null)} className="absolute top-10 right-10 text-4xl text-neutral-600 hover:text-white transition-colors font-light">&times;</button>

            <header className="mb-20">
              <h2 className="text-3xl font-bold tracking-tight text-white mb-2">Form Settings</h2>
              <p className="text-neutral-500 text-[10px] font-black tracking-widest uppercase">{settingsForm.name}</p>
            </header>

            <div className="space-y-20">
              <section>
                <div className="mb-6">
                  <h3 className="text-xs font-black tracking-[0.2em] text-white uppercase mb-2">1. Form Name</h3>
                  <p className="text-[10px] text-neutral-600 font-medium leading-relaxed uppercase tracking-tight">How this form appears in your dashboard.</p>
                </div>
                <div className="bg-white/[0.02] border border-white/5 p-1">
                  <input
                    value={settingsForm.name || ''}
                    onChange={async (e) => {
                      const newName = e.target.value;
                      await updateDoc(doc(db, 'forms', settingsForm.id), { name: newName });
                    }}
                    placeholder="e.g. Contact Us Form"
                    className="w-full bg-transparent p-6 text-xs font-bold tracking-widest text-white outline-none focus:bg-white/[0.04] transition-all uppercase placeholder:text-neutral-800"
                  />
                </div>
              </section>

              <section>
                <div className="mb-6">
                  <h3 className="text-xs font-black tracking-[0.2em] text-white uppercase mb-2">2. Email Subject</h3>
                  <p className="text-[10px] text-neutral-600 font-medium leading-relaxed uppercase tracking-tight">The subject line for emails sent to you when someone fills the form.</p>
                </div>
                <div className="bg-white/[0.02] border border-white/5 p-1">
                  <input
                    value={settingsForm.emailSubject || ''}
                    onChange={async (e) => {
                      const newSubject = e.target.value;
                      await updateDoc(doc(db, 'forms', settingsForm.id), { emailSubject: newSubject });
                    }}
                    placeholder="e.g. New Form Submission"
                    className="w-full bg-transparent p-6 text-xs font-bold tracking-widest text-white outline-none focus:bg-white/[0.04] transition-all uppercase placeholder:text-neutral-800"
                  />
                </div>
              </section>

              <section>
                <div className="mb-6">
                  <h3 className="text-xs font-black tracking-[0.2em] text-white uppercase mb-2">3. Website Integration</h3>
                  <p className="text-[10px] text-neutral-600 font-medium leading-relaxed uppercase tracking-tight">Use this URL in your website's form code to start receiving submissions.</p>
                </div>
                <div className="flex gap-1 bg-white/[0.02] border border-white/5 p-1">
                  <div className="flex-1 p-5 text-[10px] font-mono text-neutral-500 truncate tracking-tighter self-center">
                    {window.location.hostname === 'localhost'
                      ? `http://localhost:5001/inform-326bd/us-central1/webhookHandler?formId=${settingsForm.id}`
                      : `https://us-central1-inform-326bd.cloudfunctions.net/webhookHandler?formId=${settingsForm.id}`}
                  </div>
                  <button
                    onClick={() => {
                      const url = window.location.hostname === 'localhost'
                        ? `http://localhost:5001/inform-326bd/us-central1/webhookHandler?formId=${settingsForm.id}`
                        : `https://us-central1-inform-326bd.cloudfunctions.net/webhookHandler?formId=${settingsForm.id}`;
                      navigator.clipboard.writeText(url);
                    }}
                    className="bg-white text-black px-8 text-[9px] font-black tracking-[0.2em] hover:bg-neutral-200 transition-all uppercase"
                  >
                    Copy Link
                  </button>
                </div>
              </section>

              <section>
                <div className="mb-6">
                  <h3 className="text-xs font-black tracking-[0.2em] text-white uppercase mb-2">4. Custom API Endpoint</h3>
                  <p className="text-[10px] text-neutral-600 font-medium leading-relaxed uppercase tracking-tight">Direct endpoint for custom integrations. Supports JSON payloads and requires formId.</p>
                </div>
                <div className="flex gap-1 bg-white/[0.02] border border-white/5 p-1 mb-4">
                  <div className="flex-1 p-5 text-[10px] font-mono text-neutral-500 truncate tracking-tighter self-center">
                    {`https://api-inform.bythub.in/?formId=${settingsForm.id}`}
                  </div>
                  <button
                    onClick={() => {
                      const url = `https://api-inform.bythub.in/?formId=${settingsForm.id}`;
                      navigator.clipboard.writeText(url);
                    }}
                    className="bg-white text-black px-8 text-[9px] font-black tracking-[0.2em] hover:bg-neutral-200 transition-all uppercase"
                  >
                    Copy Link
                  </button>
                </div>
                <div className="bg-black/40 border border-white/5 p-6 rounded-sm relative group">
                  <div className="flex justify-between items-center mb-4">
                    <div className="text-[8px] font-black text-neutral-700 uppercase tracking-widest">cURL Instruction</div>
                    <button 
                      onClick={() => {
                        const curl = `curl -X POST "https://api-inform.bythub.in/?formId=${settingsForm.id}" \\
     -H "Content-Type: application/json" \\
     -d '{"name": "John Doe", "email": "john@example.com", "message": "Hello!"}'`;
                        navigator.clipboard.writeText(curl);
                      }}
                      className="text-[8px] font-black px-3 py-1 uppercase tracking-widest text-neutral-500 hover:text-white transition-colors"
                    >
                      Copy cURL
                    </button>
                  </div>
                  <pre className="text-[10px] font-mono text-neutral-400 overflow-x-auto custom-scrollbar leading-relaxed">
{`curl -X POST "https://api-inform.bythub.in/?formId=${settingsForm.id}" \\
     -H "Content-Type: application/json" \\
     -d '{
  "name": "John Doe",
  "email": "john@example.com",
  "message": "Hello!"
}'`}
                  </pre>
                </div>
              </section>

              <section>
                <div className="mb-6 flex justify-between items-center">
                  <div>
                    <h3 className="text-xs font-black tracking-[0.2em] text-white uppercase mb-2">5. Email Recipients</h3>
                    <p className="text-[10px] text-neutral-600 font-medium leading-relaxed uppercase tracking-tight">Who should receive an email when this form is submitted?</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {(settingsForm.recipientEmails || []).map(email => (
                      <span key={email} className="bg-white/5 pl-4 pr-1 py-1.5 text-[9px] font-black text-neutral-400 flex items-center gap-3 border border-white/5 group hover:border-white/10 transition-all uppercase tracking-widest">
                        {email}
                        <button onClick={async () => {
                          const emails = settingsForm.recipientEmails.filter(e => e !== email);
                          await updateDoc(doc(db, 'forms', settingsForm.id), { recipientEmails: emails });
                        }} className="w-8 h-8 flex items-center justify-center hover:bg-red-500/10 hover:text-red-500 transition-colors text-lg font-light">&times;</button>
                      </span>
                    ))}
                  </div>

                  <div className="flex gap-2 bg-white/[0.02] border border-white/5 p-1">
                    <input
                      value={emailInput}
                      onChange={e => setEmailInput(e.target.value)}
                      placeholder="Add email address..."
                      className="flex-1 bg-transparent px-6 py-5 text-[10px] font-black tracking-[0.2em] focus:outline-none placeholder:text-neutral-900 uppercase"
                    />
                    <button
                      onClick={() => addEmail(settingsForm)}
                      className="bg-white text-black px-10 py-5 font-black text-[9px] uppercase tracking-[0.2em] hover:bg-neutral-200 transition-all"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* Submissions Modal */}
      {selectedForm && (
        <div className="fixed inset-0 bg-black/95 flex items-center justify-center backdrop-blur-2xl z-[1000] p-4">
          <div className="bg-[#0a0a0a] w-full max-w-7xl h-[85vh] flex flex-col border border-white/5 shadow-2xl rounded-sm overflow-hidden">
            <header className="p-10 border-b border-white/5 flex justify-between items-center bg-gradient-to-r from-white/[0.02] to-transparent">
              <div className="flex items-center gap-10">
                <div>
                  <h2 className="text-2xl font-bold tracking-tight text-white italic">Submissions</h2>
                  <p className="text-neutral-500 text-[10px] font-black uppercase tracking-widest">{selectedForm.name}</p>
                </div>

                <div className="flex items-center gap-4 border-l border-white/10 pl-10">
                  <span className="text-[9px] font-black text-neutral-600 uppercase tracking-widest">Filter by</span>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="bg-black border border-white/10 rounded-sm px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white outline-none focus:border-white transition-all appearance-none cursor-pointer"
                  >
                    <option value="all">All Time</option>
                    {Array.from({ length: 12 }, (_, i) => {
                      const d = new Date();
                      d.setMonth(d.getMonth() - i);
                      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                      const label = d.toLocaleDateString([], { month: 'long', year: 'numeric' });
                      return <option key={val} value={val}>{label}</option>;
                    })}
                  </select>
                </div>
              </div>
              <button
                onClick={() => setSelectedForm(null)}
                className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/5 transition-colors text-neutral-500 hover:text-white"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </header>

            <div className="flex-1 overflow-auto custom-scrollbar">
              <table className="w-full border-collapse text-left">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-black/50 backdrop-blur-md">
                    <th className="px-8 py-5 text-[10px] font-black tracking-[0.2em] text-neutral-500 border-b border-white/10 uppercase">Date & Time</th>
                    <th className="px-8 py-5 text-[10px] font-black tracking-[0.2em] text-neutral-500 border-b border-white/10 uppercase">Email Status</th>
                    {Array.from(new Set(submissions.flatMap(s => Object.keys(s.data || {})))).map(h => (
                      <th key={h} className="px-8 py-5 text-[10px] font-black tracking-[0.2em] text-neutral-500 border-b border-white/10 uppercase">{h}</th>
                    ))}
                    <th className="px-8 py-5 text-[10px] font-black tracking-[0.2em] text-neutral-500 border-b border-white/10 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.03]">
                  {submissions.map((sub) => {
                    const statusConfig = {
                      queued: { color: 'bg-neutral-500', text: 'text-neutral-500', label: 'Queued' },
                      processing: { color: 'bg-yellow-500', text: 'text-yellow-500', label: 'Processing' },
                      completed: { color: 'bg-green-500', text: 'text-green-500', label: 'Sent' },
                      error: { color: 'bg-red-500', text: 'text-red-500', label: 'Failed' },
                      limited: { color: 'bg-orange-500', text: 'text-orange-500', label: 'Limited' }
                    };
                    const config = statusConfig[sub.status || 'queued'] || statusConfig.queued;

                    return (
                      <tr key={sub.id} className="group hover:bg-white/[0.02] transition-colors duration-150">
                        <td className="px-8 py-6 align-top">
                          <div className="text-xs font-mono font-bold text-white mb-0.5 group-hover:translate-x-1 transition-transform inline-block">
                            {sub.timestamp?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-600">
                            {sub.timestamp?.toDate().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                          </div>
                        </td>
                        <td className="px-8 py-6 align-top">
                          <div className="flex items-center gap-2 mb-1">
                            <div className={`w-1.5 h-1.5 rounded-full ${config.color} shadow-[0_0_8px_rgba(255,255,255,0.1)]`} />
                            <div className="relative group/status">
                              <span className={`text-[10px] font-black tracking-[0.1em] uppercase ${config.text} ${sub.error ? 'cursor-help border-b border-dashed border-white/20' : ''}`}>
                                {config.label}
                              </span>
                              {sub.error && (
                                <div className="absolute left-0 top-full mt-2 hidden group-hover/status:block z-50">
                                  <div className="bg-[#1a1a1a] border border-white/10 px-3 py-2 shadow-2xl rounded-sm whitespace-nowrap">
                                    <div className="text-[9px] font-black text-red-500 uppercase tracking-[0.2em] mb-1">Error: {sub.error}</div>
                                    {sub.errorMessage && <div className="text-[8px] text-neutral-400 font-mono lowercase max-w-[200px] whitespace-normal leading-relaxed">{sub.errorMessage}</div>}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        {Array.from(new Set(submissions.flatMap(s => Object.keys(s.data || {})))).map(h => (
                          <td key={h} className="px-8 py-6 align-top max-w-xs">
                            {typeof sub.data?.[h] === 'object' ? (
                              <div className="bg-black/40 border border-white/5 p-3 rounded-sm">
                                <pre className="text-[10px] font-mono text-neutral-400 overflow-x-auto custom-scrollbar leading-relaxed">
                                  {JSON.stringify(sub.data[h], null, 2)}
                                </pre>
                              </div>
                            ) : (
                              <button
                                onClick={() => setSelectedSubmission(sub)}
                                className="text-left text-xs text-neutral-400 group-hover:text-neutral-200 transition-colors leading-relaxed break-all max-w-[180px] line-clamp-3 hover:text-white"
                                title="View full submission"
                              >
                                {String(sub.data?.[h] || '—')}
                              </button>
                            )}
                          </td>
                        ))}
                        <td className="px-8 py-6 align-top">
                          <button
                            onClick={() => setSelectedSubmission(sub)}
                            className="text-[9px] font-black uppercase tracking-[0.2em] text-white/70 hover:text-white"
                          >
                            Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {submissions.length === 0 && (
                <div className="flex flex-col items-center justify-center p-32 text-center">
                  <h3 className="text-sm font-bold tracking-widest text-neutral-500 uppercase mb-2">No submissions yet</h3>
                </div>
              )}
            </div>
          </div>
        </div>
      )}


      {selectedSubmission && (
        <div className="fixed inset-0 bg-black/90 z-[1100] flex items-center justify-center p-4">
          <div className="w-full max-w-3xl border border-white/10 bg-[#0a0a0a] max-h-[80vh] overflow-auto p-8">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold">Submission Details</h3>
              <button onClick={() => setSelectedSubmission(null)} className="text-2xl text-neutral-500 hover:text-white">&times;</button>
            </div>
            <pre className="text-xs text-neutral-300 whitespace-pre-wrap break-words bg-black/40 border border-white/10 p-4">
              {JSON.stringify(selectedSubmission, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 bg-black/95 flex items-center justify-center backdrop-blur-3xl z-[1000] p-6">
          <div className="bg-[#0a0a0a] p-16 w-full max-w-lg border border-white/5 shadow-2xl relative">
            <button onClick={() => setIsCreateModalOpen(false)} className="absolute top-8 right-8 text-3xl text-neutral-600 hover:text-white font-light">&times;</button>
            <h2 className="text-3xl font-bold tracking-tighter text-white mb-12 text-center">New Form</h2>
            <form onSubmit={createForm}>
              <div className="mb-12">
                <label className="text-[9px] font-black tracking-[0.4em] text-neutral-600 block mb-6 uppercase">Form Name</label>
                <input
                  autoFocus
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Contact Form"
                  className="w-full bg-transparent border-b border-white/10 py-4 text-xl font-bold tracking-tight outline-none focus:border-white transition-all placeholder:text-neutral-900 uppercase"
                />
              </div>
              <div className="flex flex-col gap-6">
                <button type="submit" className="w-full bg-white text-black py-6 font-black uppercase tracking-[0.4em] text-[10px] hover:bg-neutral-200 transition-all active:scale-95">Create Form</button>
                <button type="button" onClick={() => setIsCreateModalOpen(false)} className="w-full py-4 text-[9px] font-black text-neutral-700 tracking-[0.4em] uppercase hover:text-white transition-colors">Go Back</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Panel Modal */}
      {isAdmin && isAdminModalOpen && (
        <div className="fixed inset-0 bg-black/95 flex items-center justify-center backdrop-blur-2xl z-[1000] p-4">
          <div className="bg-[#0a0a0a] w-full max-w-5xl h-[80vh] flex flex-col border border-white/5 shadow-2xl rounded-sm overflow-hidden relative">
            <header className="p-10 border-b border-white/5 flex justify-between items-center">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-white italic">Admin Panel</h2>
                <p className="text-neutral-500 text-[10px] font-black uppercase tracking-widest">Manage User Limits</p>
              </div>
              <button
                onClick={() => setIsAdminModalOpen(false)}
                className="text-3xl text-neutral-600 hover:text-white transition-colors font-light"
              >
                &times;
              </button>
            </header>

            <div className="flex-1 overflow-auto custom-scrollbar p-10">
              <div className="space-y-6">
                {allUsers.map(u => (
                  <div key={u.id} className="bg-white/[0.02] border border-white/5 p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                    <div>
                      <div className="text-sm font-bold text-white mb-1">{u.email}</div>
                      <div className="text-[9px] font-mono text-neutral-500 uppercase tracking-widest">ID: {u.id}</div>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const formLimit = e.target.formLimit.value;
                        const reqLimit = e.target.reqLimit.value;
                        updateLimits(u.id, formLimit, reqLimit);
                      }}
                      className="flex items-center gap-4"
                    >
                      <div>
                        <label className="block text-[8px] font-black text-neutral-600 tracking-widest uppercase mb-2">Form Limit</label>
                        <input name="formLimit" type="number" defaultValue={u.formLimit || 1} className="w-24 bg-black border border-white/10 px-4 py-2 text-xs text-white outline-none focus:border-white transition-all" />
                      </div>
                      <div>
                        <label className="block text-[8px] font-black text-neutral-600 tracking-widest uppercase mb-2">Req/Form</label>
                        <input name="reqLimit" type="number" defaultValue={u.requestLimitPerForm || 25} className="w-24 bg-black border border-white/10 px-4 py-2 text-xs text-white outline-none focus:border-white transition-all" />
                      </div>
                      <button type="submit" className="bg-white text-black px-6 py-2 h-[34px] mt-[22px] text-[9px] font-black tracking-[0.2em] uppercase hover:bg-neutral-200 transition-all">Save</button>
                    </form>
                  </div>
                ))}
                {allUsers.length === 0 && <div className="text-center text-neutral-500 text-xs py-10">Loading users...</div>}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
