"use client";

import { useEffect } from "react";
import { logEvent } from "@/lib/logger";
import { aiWordingMarkers } from "@/lib/surveys/eligibility";
import { loadFieldTyping, saveFieldTyping } from "@/lib/keystroke-store";
import { isFromPage, isLongPaste, recordPageCopy, selectedText } from "@/lib/page-clipboard";

/**
 * Keystroke tracking for every text answer, modelled on the Oak Lab
 * keystroke-tracker (Asher & Gold; github.com/the-oak-lab/keystroke-tracker).
 * Instead of judging what an answer says, it records how it was entered:
 *
 *   qid, keypresses (key-down events), pastes, copies, keystroke_order, text
 *
 * plus what this app needs on top: cuts and drops, how much text was pasted or
 * dropped in, characters inserted with the on-screen math keypad (which has no
 * keystrokes), and timing. One `keystroke_log` event per answer, sent when the
 * participant leaves the box or the page (latest one wins); a chat message is
 * its own answer, sent when it's submitted.
 *
 * Each paste or drop is also classed as from the page or from outside it
 * (lib/page-clipboard): copies, cuts and drags anywhere on a study page are
 * remembered for that. Text the browser reports as typed (phone keyboards,
 * autocorrect) is counted too, so it isn't mistaken for inserted text.
 *
 * The flags are computed in the analysis and the pre-test gate, not here —
 * see lib/tests/ai-check.ts and lib/tests/pretest-gate.ts.
 *
 * Answers are identified by `data-qid` on the field (e.g. "pretest:1b"); a
 * field without one falls back to its page and placeholder. Nothing is logged
 * in instructor preview or tooling (logEvent drops it).
 *
 * Pre-test boxes also keep their counts in the browser (lib/keystroke-store)
 * for the pre-test gate, and pick them back up after a reload.
 */

const MAX_ORDER = 3000;

/** Input types that mean the participant typed (not pasted, dropped or scripted). */
const TYPED_INPUT = ["insertText", "insertCompositionText", "insertReplacementText"];

type Log = {
  qid: string;
  path: string;
  keypresses: number;
  pastes: number;
  copies: number;
  cuts: number;
  drops: number;
  pasted_chars: number;
  dropped_chars: number;
  /** Pastes/drops of more than 3 characters from outside the page, and their length. */
  outside_pastes: number;
  outside_pasted_chars: number;
  keypad_chars: number;
  /** Characters reported as typed input (insertText, composition, autocorrect). */
  typed_chars: number;
  keystroke_order: string[];
  text: string;
  first_input_at: number | null;
  last_input_at: number | null;
  segment: number;
};

type Field = HTMLTextAreaElement | HTMLInputElement;

/**
 * Pages and fields that are never tracked. The consent form asks for the
 * participant's full name, which must not end up in the analysis logs (the
 * consent text promises names are kept separate, in `consents`). Any field can
 * also opt out with `data-no-track`.
 */
const UNTRACKED_PATHS = ["/consent"];

const isUntracked = (el: Element): boolean =>
  !!el.closest("[data-no-track]") ||
  UNTRACKED_PATHS.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));

const isTextField = (target: EventTarget | null): target is Field => {
  const field =
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement &&
      ["text", "search", "number", "email", "url", ""].includes(target.type));
  return field && !isUntracked(target as Element);
};

/** The study step a field belongs to, as used for scenario_id elsewhere. */
function scenarioFor(path: string): string {
  const [first, second] = path.split("/").filter(Boolean);
  if ((first === "survey" || first === "test") && second) return second;
  if (first === "lesson" && second) return `lesson-${second}`;
  return first ?? "-";
}

export default function KeystrokeTracker() {
  useEffect(() => {
    const logs = new Map<string, Log>();
    const dirty = new Set<string>();

    const qidOf = (el: Field) =>
      el.dataset.qid ||
      `${location.pathname}|${el.name || el.id || el.getAttribute("aria-label") || el.placeholder || "field"}`;

    const logFor = (el: Field): Log => {
      const qid = qidOf(el);
      let log = logs.get(qid);
      if (!log) {
        // Counts from before a reload, for boxes the store keeps (pre-test).
        const saved = loadFieldTyping(qid);
        log = {
          qid,
          path: location.pathname,
          keypresses: saved?.keypresses ?? 0,
          pastes: saved?.pastes ?? 0,
          copies: 0,
          cuts: 0,
          drops: saved?.drops ?? 0,
          pasted_chars: saved?.pastedChars ?? 0,
          dropped_chars: saved?.droppedChars ?? 0,
          outside_pastes: saved?.outsidePastes ?? 0,
          outside_pasted_chars: saved?.outsidePastedChars ?? 0,
          keypad_chars: saved?.keypadChars ?? 0,
          typed_chars: saved?.typedChars ?? 0,
          keystroke_order: [],
          text: el.value,
          first_input_at: null,
          last_input_at: null,
          segment: 0,
        };
        logs.set(qid, log);
      }
      return log;
    };

    /** Keeps the running counts in the browser for the pre-test gate. */
    const keep = (log: Log) =>
      saveFieldTyping(log.qid, {
        keypresses: log.keypresses,
        pastes: log.pastes,
        drops: log.drops,
        pastedChars: log.pasted_chars,
        droppedChars: log.dropped_chars,
        keypadChars: log.keypad_chars,
        outsidePastes: log.outside_pastes,
        outsidePastedChars: log.outside_pasted_chars,
        typedChars: log.typed_chars,
        chars: log.text.length,
      });

    const record = (el: Field, entry: string, patch: (log: Log) => void) => {
      const log = logFor(el);
      patch(log);
      if (log.keystroke_order.length < MAX_ORDER) log.keystroke_order.push(entry);
      const now = Date.now();
      if (log.first_input_at == null) log.first_input_at = now;
      log.last_input_at = now;
      log.text = el.value;
      dirty.add(log.qid);
      keep(log);
    };

    const send = (log: Log) => {
      const { segment, ...data } = log;
      void logEvent("keystroke_log", scenarioFor(log.path), {
        ...data,
        // A chat box holds one answer per sent message.
        qid: segment ? `${log.qid}#${segment}` : log.qid,
        chars: log.text.length,
        // AI-style wording (LaTeX, markdown, chatbot phrasing): a mark for
        // review. Only the screener and the pre-test stop anyone for it.
        ai_wording: aiWordingMarkers(log.text),
      });
      dirty.delete(log.qid);
    };

    const flush = (qid: string) => {
      const log = logs.get(qid);
      if (log && dirty.has(qid)) send(log);
    };
    const flushAll = () => [...dirty].forEach(flush);

    // Counted on key-down (not key-up): a chat message is sent on Enter's
    // key-down, so a key-up count missed the last key of a quickly sent reply
    // and gave it to the next message. This listener is on the document in the
    // capture phase, so it runs before the field's own Enter handler. Held-key
    // auto-repeats are not extra presses.
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isTextField(e.target) || e.repeat) return;
      record(e.target, e.key, (log) => {
        log.keypresses += 1;
      });
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!isTextField(e.target)) return;
      const text = e.clipboardData?.getData("text") ?? "";
      const el = e.target;
      // Judged now, before the text lands in the box.
      const outside = isLongPaste(text) && !isFromPage(text);
      // The pasted text lands after this event; record once it has.
      setTimeout(() =>
        record(el, outside ? "paste:outside" : "paste", (log) => {
          log.pastes += 1;
          log.pasted_chars += text.length;
          if (outside) {
            log.outside_pastes += 1;
            log.outside_pasted_chars += text.length;
          }
        })
      );
    };
    // Anything copied, cut or dragged on a study page may be pasted back in.
    const rememberSelection = (e: Event) => {
      if (e.target instanceof Element && isUntracked(e.target)) return;
      recordPageCopy(selectedText(e.target));
    };
    const onCopy = (e: ClipboardEvent) => {
      rememberSelection(e);
      if (!isTextField(e.target)) return;
      record(e.target, "copy", (log) => {
        log.copies += 1;
      });
    };
    const onCut = (e: ClipboardEvent) => {
      rememberSelection(e);
      if (!isTextField(e.target)) return;
      const el = e.target;
      setTimeout(() =>
        record(el, "cut", (log) => {
          log.cuts += 1;
        })
      );
    };
    const onDrop = (e: DragEvent) => {
      if (!isTextField(e.target)) return;
      const text = e.dataTransfer?.getData("text") ?? "";
      if (!text) return;
      const el = e.target;
      const outside = isLongPaste(text) && !isFromPage(text);
      setTimeout(() =>
        record(el, outside ? "drop:outside" : "drop", (log) => {
          log.drops += 1;
          log.dropped_chars += text.length;
          if (outside) {
            log.outside_pastes += 1;
            log.outside_pasted_chars += text.length;
          }
        })
      );
    };
    const onKeypad = (e: Event) => {
      if (!isTextField(e.target)) return;
      const text = String((e as CustomEvent).detail?.text ?? "");
      const el = e.target;
      setTimeout(() =>
        record(el, `keypad:${text}`, (log) => {
          log.keypad_chars += text.length;
        })
      );
    };
    const onInput = (e: Event) => {
      if (!isTextField(e.target)) return;
      const log = logFor(e.target);
      // Text the browser reports as typed: phone keyboards and input methods
      // (whose keys don't always show as key presses) and autocorrect.
      if (e instanceof InputEvent && TYPED_INPUT.includes(e.inputType)) {
        const data = e.data ?? e.dataTransfer?.getData("text") ?? "";
        log.typed_chars += data.length;
      }
      log.text = e.target.value;
      log.last_input_at = Date.now();
      dirty.add(log.qid);
      keep(log);
    };
    // A chat message: send it as its own answer, then start the next one.
    const onSubmitted = (e: Event) => {
      if (!isTextField(e.target)) return;
      const log = logFor(e.target);
      log.text = String((e as CustomEvent).detail?.text ?? log.text);
      send(log);
      logs.set(log.qid, {
        ...log,
        keypresses: 0,
        pastes: 0,
        copies: 0,
        cuts: 0,
        drops: 0,
        pasted_chars: 0,
        dropped_chars: 0,
        outside_pastes: 0,
        outside_pasted_chars: 0,
        keypad_chars: 0,
        typed_chars: 0,
        keystroke_order: [],
        text: "",
        first_input_at: null,
        last_input_at: null,
        segment: log.segment + 1,
      });
    };
    const onFocusOut = (e: FocusEvent) => {
      if (!isTextField(e.target)) return;
      flush(qidOf(e.target));
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flushAll();
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("paste", onPaste, true);
    document.addEventListener("copy", onCopy, true);
    document.addEventListener("cut", onCut, true);
    document.addEventListener("drop", onDrop, true);
    document.addEventListener("dragstart", rememberSelection, true);
    document.addEventListener("keypad-insert", onKeypad, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("answer-submitted", onSubmitted, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushAll);
    return () => {
      flushAll();
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("copy", onCopy, true);
      document.removeEventListener("cut", onCut, true);
      document.removeEventListener("drop", onDrop, true);
      document.removeEventListener("dragstart", rememberSelection, true);
      document.removeEventListener("keypad-insert", onKeypad, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("answer-submitted", onSubmitted, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushAll);
    };
  }, []);

  return null;
}
