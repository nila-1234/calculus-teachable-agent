import ScreenOutPage from "@/components/screen-out-page";

/** Screened out at the screening questions, before the study begins. */
export default function NotEligiblePage() {
  return (
    <ScreenOutPage
      title="Thank you for your interest."
      message="You are not eligible for this study, but you will still be compensated. Submit the code below on Prolific."
    />
  );
}
