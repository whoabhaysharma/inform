import { CARD, LABEL_FAINT, BTN_SECONDARY, BTN_GHOST } from './ui/styles';

const FormCard = ({ form, requestLimit, onView, onSettings, onDelete, onShare }) => {
  const used = form.submissionCount || 0;
  const progress = requestLimit > 0 ? Math.min((used / requestLimit) * 100, 100) : 0;
  const atLimit = requestLimit > 0 && used >= requestLimit;

  return (
    <div
      className={`${CARD} p-6 sm:p-8 flex flex-col gap-6 sm:gap-8 hover:border-white/20 transition-all group relative overflow-hidden`}
    >
      <div className="flex justify-between items-start gap-4">
        <h3 className="text-lg sm:text-xl font-bold tracking-tight break-words">
          {form.name || 'Untitled form'}
        </h3>
        {atLimit && (
          <span
            className="shrink-0 border border-orange-500/40 bg-orange-500/10 text-orange-400 px-2 py-1"
            title="This form has reached its submission limit."
          >
            <span className={`${LABEL_FAINT} text-orange-400`}>Limit reached</span>
          </span>
        )}
      </div>

      <div>
        <div className="flex justify-between items-end mb-3 gap-3">
          <span className="text-3xl sm:text-4xl font-bold tracking-tighter">
            {used.toLocaleString()}
          </span>
          <span className={`${LABEL_FAINT} text-right`}>
            / {requestLimit > 0 ? requestLimit.toLocaleString() : '0'} submissions
          </span>
        </div>
        <div
          className="h-px bg-white/10 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${form.name} submission usage`}
        >
          <div
            className="h-full bg-white transition-all duration-1000 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onView}
          className={`${BTN_SECONDARY} py-4 text-[11px]`}
        >
          View
        </button>
        <button
          type="button"
          onClick={onSettings}
          className="border border-white/5 py-4 text-[11px] font-black tracking-[0.2em] uppercase text-neutral-300 hover:bg-white/10 hover:text-white transition-all"
        >
          Settings
        </button>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-white/5 pt-4">
        <button type="button" onClick={onShare} className={`${BTN_GHOST} text-[11px]`}>
          Share access
        </button>
        <button type="button" onClick={onDelete} className={`${BTN_GHOST} text-[11px] hover:text-red-500`}>
          Delete
        </button>
      </div>
    </div>
  );
};

export default FormCard;
