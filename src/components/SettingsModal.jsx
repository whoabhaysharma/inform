import { useState, useCallback } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useToast } from './ui/Toast';
import Modal from './ui/Modal';
import SharedAccess from './SharedAccess';
import { TextField } from './ui/Field';
import {
  SECTION_TITLE,
  LABEL_FAINT,
  HINT,
  INPUT,
  MONO,
  BTN_PRIMARY,
} from './ui/styles';

const endpointFor = (formId) =>
  window.location.hostname === 'localhost'
    ? `http://localhost:5001/inform-326bd/us-central1/webhookHandler?formId=${formId}`
    : `https://us-central1-inform-326bd.cloudfunctions.net/webhookHandler?formId=${formId}`;

const CopyRow = ({ value, label, onCopied }) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onCopied?.(label);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      onCopied?.(null);
    }
  };

  return (
    <div className="flex gap-1 bg-white/[0.02] border border-white/5 p-1">
      <div className={`${MONO} flex-1 p-4 text-neutral-500 truncate self-center`} title={value}>
        {value}
      </div>
      <button type="button" onClick={copy} className={`${BTN_PRIMARY} px-6 text-[11px] shrink-0`}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
};

const SettingsModal = ({ form, onClose }) => {
  const toast = useToast();
  const [recipients, setRecipients] = useState(form.recipientEmails || []);
  const [emailDraft, setEmailDraft] = useState('');

  const save = useCallback(
    async (patch, description) => {
      try {
        await updateDoc(doc(db, 'forms', form.id), patch);
        return true;
      } catch (err) {
        toast.error(err?.message || `Could not save ${description}.`);
        return false;
      }
    },
    [form.id, toast]
  );

  const addRecipient = async (e) => {
    e.preventDefault();
    const email = emailDraft.trim();
    if (!email) return;
    if (recipients.includes(email)) {
      toast.info(`${email} is already a recipient.`);
      return;
    }
    const next = [...recipients, email];
    setRecipients(next);
    if (await save({ recipientEmails: next }, 'recipients')) {
      setEmailDraft('');
      toast.success(`${email} added.`);
    } else {
      setRecipients(recipients);
    }
  };

  const removeRecipient = async (email) => {
    const next = recipients.filter((e) => e !== email);
    setRecipients(next);
    if (!(await save({ recipientEmails: next }, 'recipients'))) {
      setRecipients(recipients);
    }
  };

  const curl = `curl -X POST "https://api-inform.bythub.in/?formId=${form.id}" \\\n     -H "Content-Type: application/json" \\\n     -d '{"name": "John Doe", "email": "john@example.com", "message": "Hello!"}'`;

  return (
    <Modal
      open
      onClose={onClose}
      title="Form settings"
      subtitle={form.name || 'Untitled form'}
      size="max-w-3xl"
    >
      <div className="space-y-10 sm:space-y-12">
        <section>
          <h3 className={`${SECTION_TITLE} mb-2`}>1. Form name</h3>
          <p className={`${HINT} mb-4`}>How this form appears in your dashboard.</p>
          <TextField
            value={form.name}
            onSave={(name) => save({ name }, 'the form name')}
            placeholder="e.g. Contact Us Form"
            upper
          />
        </section>

        <section>
          <h3 className={`${SECTION_TITLE} mb-2`}>2. Email subject</h3>
          <p className={`${HINT} mb-4`}>
            The subject line for emails sent to you when someone fills the form.
          </p>
          <TextField
            value={form.emailSubject}
            onSave={(emailSubject) => save({ emailSubject }, 'the email subject')}
            placeholder="e.g. New Form Submission"
          />
        </section>

        <section>
          <h3 className={`${SECTION_TITLE} mb-2`}>3. Website integration</h3>
          <p className={`${HINT} mb-4`}>
            Use this URL in your website&apos;s form code to start receiving submissions.
          </p>
          <CopyRow
            value={endpointFor(form.id)}
            label="Endpoint URL"
            onCopied={(what) =>
              what ? toast.success(`${what} copied.`) : toast.error('Could not copy.')
            }
          />
        </section>

        <section>
          <h3 className={`${SECTION_TITLE} mb-2`}>4. Custom API endpoint</h3>
          <p className={`${HINT} mb-4`}>
            Direct endpoint for custom integrations. Accepts any JSON payload.
          </p>
          <CopyRow
            value={`https://api-inform.bythub.in/?formId=${form.id}`}
            label="Custom endpoint URL"
            onCopied={(what) =>
              what ? toast.success(`${what} copied.`) : toast.error('Could not copy.')
            }
          />
          <pre className="mt-4 text-[11px] font-mono text-neutral-400 overflow-x-auto custom-scrollbar leading-relaxed bg-black/40 border border-white/5 p-4">
            {curl}
          </pre>
        </section>

        <section>
          <h3 className={`${SECTION_TITLE} mb-2`}>5. Email recipients</h3>
          <p className={`${HINT} mb-4`}>
            Who should receive an email when this form is submitted?
          </p>

          <div className="flex flex-wrap gap-2 mb-4">
            {recipients.map((email) => (
              <span
                key={email}
                className="bg-white/5 pl-4 pr-1 py-2 text-[11px] font-black text-neutral-400 flex items-center gap-3 border border-white/5"
              >
                <span className="break-all">{email}</span>
                <button
                  type="button"
                  onClick={() => removeRecipient(email)}
                  aria-label={`Remove ${email}`}
                  className="w-7 h-7 flex items-center justify-center hover:bg-red-500/10 hover:text-red-500 transition-colors text-lg font-light"
                >
                  <span aria-hidden="true">&times;</span>
                </button>
              </span>
            ))}
            {recipients.length === 0 && (
              <p className={`${LABEL_FAINT} py-2`}>
                No recipients — submissions are stored but no email is sent.
              </p>
            )}
          </div>

          <form onSubmit={addRecipient} className="flex gap-1">
            <input
              type="email"
              value={emailDraft}
              onChange={(e) => setEmailDraft(e.target.value)}
              placeholder="name@company.com"
              aria-label="Recipient email address"
              className={`${INPUT} flex-1`}
            />
            <button
              type="submit"
              disabled={!emailDraft.trim()}
              className={`${BTN_PRIMARY} px-6 py-4 text-[11px] shrink-0`}
            >
              Add
            </button>
          </form>
        </section>

        <section className="border-t border-white/5 pt-10">
          {/* Keyed on formId so switching forms remounts the panel with clean
              field state instead of resetting it from an effect. */}
          <SharedAccess key={form.id} formId={form.id} formName={form.name} />
        </section>
      </div>
    </Modal>
  );
};

export default SettingsModal;
