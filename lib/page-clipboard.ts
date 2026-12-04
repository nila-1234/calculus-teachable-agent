/**
 * Telling pastes from the page apart from pastes from outside it.
 *
 * Decided 2026-12-04: pasting is fine when the text came from the study page
 * itself — the problem statement, or the participant's own earlier answer.
 * Only text from outside the page (another tab, an AI tool, a document) counts
 * as possible AI use, and only when it is longer than PASTE_TOLERANCE_CHARS
 * (a pasted symbol like "²" or "√" is ignored).
 *
 * A paste counts as "from the page" if its text is found in:
 *   1. something copied, cut or dragged on a study page this session
 *      (recorded by the keystroke tracker on every page);
 *   2. the text the current page shows; or
 *   3. any answer box on the current page.
 *
 * Text is compared after normalising whitespace and case, and again with
 * everything but letters and digits removed (rendered math copies with odd
 * spacing and symbols).
 */

/** Pasted or dropped text up to this many characters is never a flag. */
export const PASTE_TOLERANCE_CHARS = 3;

/** Characters beyond those typed, pasted or keypad-entered before it's a flag. */
export const UNTYPED_TOLERANCE_CHARS = 3;

const STORE_KEY = "pageClipboard";
const MAX_ENTRIES = 50;
const MAX_ENTRY_CHARS = 5000;
/** The letters-and-digits comparison only counts when it has this much to match. */
const MIN_LOOSE_CHARS = 4;

export const normalize = (text: string): string =>
  text
    .replace(/[​-‍﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const loose = (text: string): string => normalize(text).replace(/[^\p{L}\p{N}]/gu, "");

/** Whether a paste is longer than the tolerance (only these can be flags). */
export const isLongPaste = (text: string): boolean => text.trim().length > PASTE_TOLERANCE_CHARS;

/**
 * The pure check, for tests: is `text` found in any of the sources?
 * Sources are page text, answer-box values and recorded copies.
 */
export function foundIn(text: string, sources: string[]): boolean {
  const n = normalize(text);
  if (!n) return true;
  const l = loose(text);
  return sources.some((source) => {
    if (normalize(source).includes(n)) return true;
    return l.length >= MIN_LOOSE_CHARS && loose(source).includes(l);
  });
}

/** Fallback when sessionStorage is unavailable. */
let memory: string[] = [];

function storedCopies(): string[] {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return memory;
  }
}

/** Remember text copied, cut or dragged on a study page. */
export function recordPageCopy(text: string): void {
  const entry = text.slice(0, MAX_ENTRY_CHARS);
  if (!entry.trim()) return;
  const next = [...storedCopies().filter((c) => c !== entry), entry].slice(-MAX_ENTRIES);
  memory = next;
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    /* memory copy only */
  }
}

/** The text currently selected, in a field or on the page. */
export function selectedText(target: EventTarget | null): string {
  if (
    (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) &&
    target.selectionStart != null &&
    target.selectionEnd != null
  ) {
    try {
      return target.value.slice(target.selectionStart, target.selectionEnd);
    } catch {
      /* input types without a selection */
    }
  }
  return typeof window !== "undefined" ? window.getSelection()?.toString() ?? "" : "";
}

/**
 * In the browser, at the moment of the paste or drop: is this text from the
 * page? Read before the text lands, so the box being pasted into doesn't
 * already contain it.
 */
export function isFromPage(text: string): boolean {
  if (typeof document === "undefined") return false;
  const fields = [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input")]
    .map((el) => el.value)
    .filter(Boolean);
  return foundIn(text, [...storedCopies(), document.body?.innerText ?? "", ...fields]);
}
