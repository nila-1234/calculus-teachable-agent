import ScreenOutPage from "@/components/screen-out-page";

/**
 * Stopped after the pre-test by the pre-test gate (AI use, minimal effort, or
 * already scoring 90%+), or for leaving the sitting. Separate from
 * /not-eligible so the wording fits someone who has already done the pre-test.
 */
export default function StudyEndedPage() {
  return (
    <ScreenOutPage
      title="Thank you for your time."
      message="Based on your pre-test responses, the study ends here for you. You will still be compensated for the part you completed. Submit the code below on Prolific."
    />
  );
}
