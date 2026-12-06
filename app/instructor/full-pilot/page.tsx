import StudyResults from "@/components/instructor/study-results";
import { studyStart } from "@/lib/tests/cohort";

/**
 * The study start, as the team reads it: Eastern time (the study runs from
 * CMU). Formatted here on the server and passed down as text, so the page
 * shows it straight away with no flash or hydration mismatch.
 */
function formatSince(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function FullPilotResultsPage() {
  return (
    <StudyResults
      cohort="study"
      title="Full study data dashboard"
      since={formatSince(studyStart())}
      intro="A live dashboard of everyone screened since {since}: their data appears here automatically as they go through the study, and their test scores appear once they finish it."
    />
  );
}
