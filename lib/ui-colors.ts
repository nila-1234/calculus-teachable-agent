/**
 * One colour language for every participant page (team decisions, 2026-12-08
 * and 2026-12-22):
 *
 *  - blue   a choice the participant has made, before it is judged, and the
 *           step in focus. Include / Exclude and Pass / Fail are choices, so
 *           they are neutral until chosen and blue once chosen.
 *  - green  feedback only: the choice was right (check mark)
 *  - red    feedback only: the choice was wrong (x mark)
 *
 * Green and red never appear on something the participant can click, so a
 * colour can't be read as feedback before there is any.
 */
export const SELECTED_ROW = "border-blue-600 bg-blue-50";
export const SELECTED_SOLID = "border-blue-600 bg-blue-600 text-white";
export const FOCUS_STEP = "border-blue-400 bg-blue-50/40";

/** Include / Exclude / Pass / Fail: the same neutral button, blue once chosen. */
export function decisionButton(chosen: boolean): string {
  return `border-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
    chosen
      ? SELECTED_SOLID
      : "border-stone-300 bg-white text-stone-700 enabled:hover:border-blue-600 enabled:hover:text-blue-700"
  }`;
}

/** Every tag / status pill: one neutral style, whatever it labels. */
export const TAG = "bg-stone-100 text-stone-600";

/** The participant's own chat bubble: grey, so green keeps meaning "correct". */
export const OWN_BUBBLE = "bg-stone-200 text-stone-800";
