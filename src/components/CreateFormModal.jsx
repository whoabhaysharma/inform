import { useState } from 'react';
import { collection, addDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useToast } from './ui/Toast';
import Modal from './ui/Modal';
import { PlainField } from './ui/Field';
import { BTN_PRIMARY, BTN_GHOST } from './ui/styles';
const CreateFormModal = ({ open, onClose, user, profile }) => {
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const used = profile?.formLimit ?? 0;
  const max = profile?.formLimit ?? 0;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;

    if (!name.trim()) return;

    if (max === 0) {
      toast.error('You have no forms available. Ask an admin to raise your limit.');
      return;
    }
    if (used >= max) {
      toast.error(`You are using all ${max} of your forms. Ask an admin to raise your limit.`);
      return;
    }

    setBusy(true);
    try {
      await addDoc(collection(db, 'forms'), {
        name: name.trim(),
        userId: user.uid,
        userEmail: user.email,
        createdAt: new Date().toISOString(),
        submissionCount: 0,
        recipientEmails: [],
        emailSubject: '',
      });
      toast.success(`"${name.trim()}" created.`);
      setName('');
      onClose();
    } catch (err) {
      toast.error(err?.message || 'Could not create the form.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New form"
      size="max-w-lg"
    >
      <form onSubmit={submit}>
        <PlainField
          label="Form name"
          value={name}
          onChange={setName}
          placeholder="e.g. Contact Form"
          hint={`Using ${used} of ${max} forms available to you.`}
          autoFocus
          maxLength={80}
        />

        <div className="flex flex-col gap-3 mt-10">
          <button
            type="submit"
            disabled={busy || !name.trim()}
            className={`${BTN_PRIMARY} w-full py-5 text-[11px]`}
          >
            {busy ? 'Creating…' : 'Create form'}
          </button>
          <button type="button" onClick={onClose} className={`${BTN_GHOST} w-full py-4 text-[11px]`}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default CreateFormModal;
