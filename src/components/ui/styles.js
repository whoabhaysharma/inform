/**
 * Shared type styles.
 *
 * The all-caps, wide-tracked micro-label look is core to the brand, so it is
 * kept. The sizes are nudged up from the original 8-10px and tracking pulled
 * back from 0.2-0.4em, because 8px uppercase at 0.4em tracking is genuinely
 * hard to read. Single source of truth so the two surfaces stay consistent.
 */

export const LABEL = 'text-[11px] font-black tracking-[0.15em] uppercase';
export const LABEL_DIM = `${LABEL} text-neutral-500`;
export const LABEL_FAINT = `${LABEL} text-neutral-600`;
export const LABEL_XFAINT = `${LABEL} text-neutral-700`;

export const HINT = 'text-[11px] font-medium leading-relaxed tracking-tight text-neutral-500';

export const SECTION_TITLE = 'text-[13px] font-black tracking-[0.15em] uppercase';

export const VALUE = 'text-xs font-bold tracking-tight';
export const MONO = 'text-[11px] font-mono';
export const MONO_TRUNCATE = `${MONO} truncate`;

/** Focus ring. `outline-none` alone leaves keyboard users with no indicator. */
export const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export const INPUT = `w-full bg-white/[0.02] border border-white/10 px-5 py-4 text-xs text-white placeholder:text-neutral-800 outline-none focus:border-white/40 transition-colors ${FOCUS_RING}`;

export const BTN_PRIMARY =
  `bg-white text-black font-black uppercase tracking-[0.2em] hover:bg-neutral-200 transition-all active:scale-95 disabled:bg-neutral-800 disabled:text-neutral-500 disabled:cursor-not-allowed ${FOCUS_RING}`;

export const BTN_SECONDARY =
  `border border-white/10 text-white font-black uppercase tracking-[0.2em] hover:bg-white hover:text-black transition-all disabled:opacity-40 ${FOCUS_RING}`;

export const BTN_GHOST =
  `text-neutral-500 font-black uppercase tracking-[0.15em] hover:text-white transition-colors ${FOCUS_RING}`;

export const BTN_DANGER =
  `text-neutral-600 font-black uppercase tracking-[0.15em] hover:text-red-500 transition-colors disabled:opacity-40 ${FOCUS_RING}`;

export const CARD = 'bg-[#0a0a0a] border border-white/5';
