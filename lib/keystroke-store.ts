/**
 * The keystroke tracker's running counts per answer box, kept in the browser
 * so a page can act on them right away (the logs only reach the database).
 *
 * Used by the pre-test gate (lib/tests/pretest-gate.ts): at "Finish test" the
 * pre-test reads how each of its answers was entered. Only pre-test boxes are
 * kept. They go to sessionStorage, so the counts survive a reload mid-test;
 * otherwise text typed before the reload would look "untyped" afterwards.
 */

export type FieldTyping = {
  /** Key presses in the box (includes Backspace, arrows, Shift…; auto-repeats not counted). */
  keypresses: number;
  pastes: number;
  drops: number;
  pastedChars: number;
  droppedChars: number;
  /** Characters entered with the on-screen math keypad. */
  keypadChars: number;
  /**
   * Pastes and drops of more than 3 characters from outside the page
   * (lib/page-clipboard). Missing on counts saved before 2026-12-04.
   */
  outsidePastes?: number;
  outsidePastedChars?: number;
  /** Characters the browser reported as typed input (phone keyboards, autocorrect). */
  typedChars?: number;
  /** Length of the box's text after the last input. */
  chars: number;
};

/** Answer boxes whose counts are kept (by data-qid). */
const KEPT_PREFIXES = ["pretest:"];
const KEY_PREFIX = "typing:";

export const isKeptField = (qid: string): boolean => KEPT_PREFIXES.some((p) => qid.startsWith(p));

/** In-memory copy, also the fallback when storage is unavailable. */
const memory = new Map<string, FieldTyping>();

export function saveFieldTyping(qid: string, typing: FieldTyping): void {
  if (!isKeptField(qid)) return;
  memory.set(qid, typing);
  try {
    sessionStorage.setItem(`${KEY_PREFIX}${qid}`, JSON.stringify(typing));
  } catch {
    /* storage unavailable: the in-memory copy still serves this page load */
  }
}

export function loadFieldTyping(qid: string): FieldTyping | null {
  if (!isKeptField(qid)) return null;
  try {
    const raw = sessionStorage.getItem(`${KEY_PREFIX}${qid}`);
    if (raw) return JSON.parse(raw) as FieldTyping;
  } catch {
    /* fall back to memory */
  }
  return memory.get(qid) ?? null;
}

/** Every kept box whose qid starts with `prefix` (e.g. "pretest:"). */
export function fieldTypingFor(prefix: string): Record<string, FieldTyping> {
  const out: Record<string, FieldTyping> = {};
  for (const [qid, typing] of memory) if (qid.startsWith(prefix)) out[qid] = typing;
  try {
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (!key?.startsWith(`${KEY_PREFIX}${prefix}`)) continue;
      const raw = sessionStorage.getItem(key);
      if (raw) out[key.slice(KEY_PREFIX.length)] = JSON.parse(raw) as FieldTyping;
    }
  } catch {
    /* memory only */
  }
  return out;
}
