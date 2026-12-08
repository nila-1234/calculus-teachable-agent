/**
 * Definitions participants can open at any time during the instruction (the
 * book icon, components/definition-button). Edit the wording here. Math goes
 * in \( … \); **bold** marks key words.
 */
export type GlossaryEntry = { term: string; definition: string; note?: string };

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: "Critical point",
    definition:
      "A **critical point** of a function \\(f\\) is a value \\(x = c\\) in its domain where the derivative is **zero**, \\(f'(c) = 0\\), or **undefined**.",
    note:
      "A critical point is only a **candidate** for a maximum or minimum — you still need to check that it really is one (and compare with the endpoints of the domain).",
  },
];
