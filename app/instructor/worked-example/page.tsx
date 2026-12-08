import AppHeader from "@/components/app-header";
import StepIntro from "@/components/step-intro";
import WorkedExampleDemo from "@/components/worked-example";
import DefinitionButton from "@/components/definition-button";
import { WORKED_EXAMPLE, WORKED_EXAMPLE_INTRO } from "@/lib/tutorial/worked-example";

/**
 * Instructor preview of the professor's worked example (Apply Rubric tutorial),
 * shown as participants see it at /[id]/worked-example — kept as its own page.
 * Events are dropped on instructor pages. Wording: lib/tutorial/worked-example.ts.
 */
export default function WorkedExamplePage() {
  return (
    <main className="flex min-h-screen flex-col bg-stone-100">
      <AppHeader />
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        <p className="mb-4 inline-block rounded-full bg-stone-200 px-2.5 py-0.5 text-xs font-semibold text-stone-600">
          Instructor preview
        </p>
        <StepIntro {...WORKED_EXAMPLE_INTRO} />

        <div className="mt-6">
          <WorkedExampleDemo example={WORKED_EXAMPLE} />
        </div>
        <DefinitionButton />
      </div>
    </main>
  );
}
