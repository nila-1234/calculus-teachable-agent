import DefinitionButton from "@/components/definition-button";

/**
 * Every page of an agent scenario (question → create rubric → worked example →
 * grading): the definitions button stays in the top-right corner throughout.
 */
export default async function ScenarioLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      {children}
      <DefinitionButton scenarioId={id} />
    </>
  );
}
