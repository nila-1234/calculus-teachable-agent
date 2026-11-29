import AppHeader from "@/components/app-header";
import WorkedExampleDemo from "@/components/instructor/worked-example-demo";
import { WORKED_EXAMPLE } from "@/lib/tutorial/worked-example";

/**
 * Instructor demo of the professor's worked example (Apply Rubric tutorial).
 * Not part of the participant flow, and nothing here is logged. The wording
 * lives in lib/tutorial/worked-example.ts.
 */
export default function WorkedExamplePage() {
  return (
    <main className="flex min-h-screen flex-col bg-stone-100">
      <AppHeader />
      <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        <p className="text-xs font-bold uppercase tracking-wider text-lime-700">
          Instructor workspace · demo
        </p>
        <h1 className="mt-2 text-3xl font-bold text-stone-800">
          Worked example: grading with the professor
        </h1>
        <p className="mt-2 max-w-3xl text-base leading-6 text-stone-500">
          A proposed tutorial before Alex on the Apply Rubric step: a short,
          scripted click-through where Prof. Phoenix grades the first two steps
          of an answer with the participant — one error up front, correct logic
          after it. Every option can be clicked; a wrong pick gets a hint and the
          participant tries again. Not shown to participants yet; nothing on this
          page is recorded.
        </p>

        <div className="mt-6">
          <WorkedExampleDemo example={WORKED_EXAMPLE} />
        </div>
      </div>
    </main>
  );
}
