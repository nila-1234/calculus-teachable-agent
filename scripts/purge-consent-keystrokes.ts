import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

import getFirestore from "../lib/firestore";
import { opsFor, type LogEntry } from "../lib/tree";

/**
 * Deletes the keystroke logs recorded on the consent form.
 *
 * The keystroke tracker used to record every text box, including the consent
 * form's "Your full name" box, so participants' names ended up in `logs` (and in
 * the browsable `subjects/` mirror). The consent text promises names are kept
 * separate, in `consents`. The tracker no longer records that page; this removes
 * what was stored before the fix.
 *
 *   npx tsx scripts/purge-consent-keystrokes.ts            # dry run: list only
 *   npx tsx scripts/purge-consent-keystrokes.ts --confirm  # delete
 *
 * The dry run prints counts and document ids only — never the logged text.
 * Only consent-page `keystroke_log` events are touched; the consent record
 * itself (in `consents`) and every other event are left alone.
 */

async function main() {
  const confirm = process.argv.includes("--confirm");
  const db = getFirestore();

  // Two equality filters: no composite index needed, and only these documents
  // are read (the tracker logs the consent page under scenario_id "consent").
  const snap = await db
    .collection("logs")
    .where("event", "==", "keystroke_log")
    .where("scenario_id", "==", "consent")
    .get();

  if (snap.empty) {
    console.log("No consent-page keystroke logs found. Nothing to delete.");
    return;
  }

  // Each log document, plus its mirror copy under subjects/{id}/phases/.../events.
  const targets = snap.docs.map((doc) => {
    const entry = doc.data() as LogEntry;
    const mirror = opsFor(db, entry)
      .map((op) => op.ref)
      .filter((ref) => ref.path.includes("/events/"));
    return { subject: String(entry.subject_id ?? "unknown"), log: doc.ref, mirror };
  });

  const bySubject = new Map<string, number>();
  for (const t of targets) bySubject.set(t.subject, (bySubject.get(t.subject) ?? 0) + 1);

  console.log(`${targets.length} consent-page keystroke log(s) across ${bySubject.size} participant(s):`);
  for (const [subject, n] of [...bySubject].sort()) console.log(`  ${subject}: ${n}`);
  console.log(`Mirror copies in subjects/: ${targets.reduce((s, t) => s + t.mirror.length, 0)}`);

  if (!confirm) {
    console.log("\nDry run — nothing deleted. Re-run with --confirm to delete these.");
    return;
  }

  // Batched deletes (max 500 writes per batch). Deleting a missing mirror doc is
  // a no-op, so a partial earlier run is safe to repeat.
  const refs = targets.flatMap((t) => [t.log, ...t.mirror]);
  for (let i = 0; i < refs.length; i += 450) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + 450)) batch.delete(ref);
    await batch.commit();
  }
  console.log(`\nDeleted ${refs.length} document(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
