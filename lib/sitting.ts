import { getSubjectId, UNKNOWN_SUBJECT_ID } from "@/lib/subject";

/**
 * One sitting (decided 2026-12-04): from "Start the test" on the pre-test until
 * the post-survey is submitted, the study must be done in one go. A participant
 * who closes the tab and comes back — in a new tab or another browser — ends
 * the study, on the same screen-out page and code as the other stops. A reload
 * is fine: the tab keeps its sitting marker.
 *
 * Kept in three places:
 *  - sessionStorage: this tab holds the sitting (survives a reload, not a close);
 *  - localStorage: this browser started a sitting (and whether it finished);
 *  - the server, `sittings/{subject_id}`, written by /api/log from the
 *    pre-test's `test_started` and the post-survey's `survey_completed`, so a
 *    return in another browser is caught too (read by /api/pretest-gate).
 *
 * Judged on arrival by lib/tests/pretest-gate.ts (checkPretestStopOnArrival).
 */

const tabKey = (id: string) => `sitting:tab:${id}`;
const startedKey = (id: string) => `sitting:started:${id}`;
const doneKey = (id: string) => `sitting:done:${id}`;

/** What the server knows about this participant's sitting. */
export type ServerSitting = "none" | "open" | "done";

const subject = (): string | null => {
  if (typeof window === "undefined") return null;
  const id = getSubjectId();
  return id === UNKNOWN_SUBJECT_ID ? null : id;
};

/** At "Start the test" on the pre-test: this tab now holds the sitting. */
export function startSitting(): void {
  const id = subject();
  if (!id) return;
  try {
    const now = new Date().toISOString();
    sessionStorage.setItem(tabKey(id), now);
    if (!localStorage.getItem(startedKey(id))) localStorage.setItem(startedKey(id), now);
  } catch {
    /* storage unavailable: the server record still covers other browsers */
  }
}

/** When the post-survey is submitted: the sitting is over. */
export function finishSitting(): void {
  const id = subject();
  if (!id) return;
  try {
    localStorage.setItem(doneKey(id), "true");
  } catch {
    /* ignore */
  }
}

/** This tab is the one that started the sitting (or a reload of it). */
export function holdsSitting(): boolean {
  const id = subject();
  if (!id) return false;
  try {
    return Boolean(sessionStorage.getItem(tabKey(id)));
  } catch {
    return false;
  }
}

/** When this browser started the sitting, if it did. */
export function localSittingStart(): string | null {
  const id = subject();
  if (!id) return null;
  try {
    return localStorage.getItem(startedKey(id));
  } catch {
    return null;
  }
}

export function sittingFinishedLocally(): boolean {
  const id = subject();
  if (!id) return false;
  try {
    return localStorage.getItem(doneKey(id)) === "true";
  } catch {
    return false;
  }
}

/**
 * The pure rule, for tests: a sitting was started (here or elsewhere), isn't
 * finished, and this tab doesn't hold it.
 */
export function sittingBroken({
  holds,
  startedHere,
  finishedHere,
  server,
}: {
  holds: boolean;
  startedHere: boolean;
  finishedHere: boolean;
  /** null when the server wasn't (or couldn't be) asked. */
  server: ServerSitting | null;
}): "new tab" | "another browser" | null {
  if (holds || finishedHere || server === "done") return null;
  if (startedHere) return "new tab";
  if (server === "open") return "another browser";
  return null;
}
