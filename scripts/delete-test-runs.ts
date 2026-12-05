import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

import { FieldPath, type DocumentReference } from "firebase-admin/firestore";
import getFirestore from "../lib/firestore";

/**
 * Deletes the team's own test runs: every document of participants whose ID
 * starts with a given `test-` prefix.
 *
 *   npx tsx scripts/delete-test-runs.ts --prefix test-corina            # dry run: list only
 *   npx tsx scripts/delete-test-runs.ts --prefix test-corina --confirm  # delete
 *
 * Covers, for each matching participant:
 *   logs, pilot_logs           events (subject_id)
 *   subjects/{id}              the browsable copy, with everything nested under it
 *   assignments/{id}           their arm (test runs never count toward the split)
 *   consents/{id}              their consent record
 *   grades/{id}__{test}        stored AI grades
 *   pretest_stops/{id}         the pre-test gate's stop record
 *   sittings/{id}              their one-sitting record (lib/sitting.ts)
 *
 * Only prefixes starting with "test-" are accepted, so a real participant can
 * never be matched. The dry run prints IDs and counts only — never content.
 */

const TEAM_TEST_PREFIX = "test-";
const END = "";

function prefixArg(): string {
  const i = process.argv.indexOf("--prefix");
  const prefix = i >= 0 ? process.argv[i + 1]?.trim() : "";
  if (!prefix || !prefix.toLowerCase().startsWith(TEAM_TEST_PREFIX) || prefix.length <= TEAM_TEST_PREFIX.length) {
    console.error(`Give a team test prefix, e.g. --prefix test-corina (must start with "${TEAM_TEST_PREFIX}" and name someone).`);
    process.exit(1);
  }
  return prefix;
}

async function main() {
  const prefix = prefixArg();
  const confirm = process.argv.includes("--confirm");
  const db = getFirestore();

  // Events, matched on subject_id. select() with no fields: ids only.
  const byField = async (collection: string) =>
    (
      await db
        .collection(collection)
        .where("subject_id", ">=", prefix)
        .where("subject_id", "<", `${prefix}${END}`)
        .select()
        .get()
    ).docs.map((d) => d.ref);

  // Per-participant records, matched on the document id (encoded subject id).
  const encoded = encodeURIComponent(prefix);
  const byId = async (collection: string) =>
    (
      await db
        .collection(collection)
        .where(FieldPath.documentId(), ">=", encoded)
        .where(FieldPath.documentId(), "<", `${encoded}${END}`)
        .select()
        .get()
    ).docs.map((d) => d.ref);

  const flat: Record<string, DocumentReference[]> = {
    logs: await byField("logs"),
    pilot_logs: await byField("pilot_logs"),
    assignments: await byId("assignments"),
    consents: await byId("consents"),
    grades: await byId("grades"),
    pretest_stops: await byId("pretest_stops"),
    sittings: await byId("sittings"),
  };

  // subjects/{id}: the top document may not exist (only its nested data), so
  // list document references rather than query.
  const subjects = (await db.collection("subjects").listDocuments()).filter((ref) => ref.id.startsWith(prefix));

  // Which participants were found (from the subjects/ folders and per-participant records).
  const ids = new Set<string>(subjects.map((r) => r.id));
  for (const ref of [...flat.assignments, ...flat.consents, ...flat.pretest_stops, ...flat.sittings]) ids.add(decodeURIComponent(ref.id));

  console.log(`Prefix "${prefix}" — participants: ${[...ids].sort().join(", ") || "none found"}`);
  for (const [name, refs] of Object.entries(flat)) console.log(`  ${name.padEnd(14)} ${refs.length}`);
  console.log(`  ${"subjects/".padEnd(14)} ${subjects.length} participant folder(s), with everything nested under them`);

  const total = Object.values(flat).reduce((s, r) => s + r.length, 0);
  if (!total && !subjects.length) {
    console.log("\nNothing to delete.");
    return;
  }
  if (!confirm) {
    console.log("\nDry run — nothing deleted. Re-run with --confirm to delete these.");
    return;
  }

  // Batched deletes (max 500 writes per batch); deleting a missing doc is a
  // no-op, so a partial earlier run is safe to repeat.
  const refs = Object.values(flat).flat();
  for (let i = 0; i < refs.length; i += 450) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + 450)) batch.delete(ref);
    await batch.commit();
  }
  for (const ref of subjects) await db.recursiveDelete(ref);
  console.log(`\nDeleted ${refs.length} document(s) and ${subjects.length} subjects/ folder(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
