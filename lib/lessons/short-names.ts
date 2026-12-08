/**
 * Short names for the control arm's lesson questions, keyed by question id
 * (public/data/lessons/lesson-*.json). The lesson files have prompts only; the
 * dashboard uses these names in lists and shows the full prompt on demand.
 * Written by hand from the prompts (2026-12-07); a missing id falls back to
 * the prompt.
 */
export const LESSON_SHORT_NAMES: Record<string, string> = {
  // Lesson 1 · Setting up an applied optimization problem
  "7d167047-33bf-4fff-84ac-3a8441efecfd": "Objective function",
  "f87cc85a-96fa-449c-bbae-c429a0d18562": "Solve constraint",
  "29c76f37-5a64-45dd-891e-a483190ef8ce": "Domain",
  "dc3b890c-7ce7-4674-910e-ab464c9e5a35": "Garden area",
  "055fc8be-e6ad-43fa-8371-5a6a86b64e89": "Circular playground optimization",
  "789da689-a162-4c4b-ac29-35152204d639": "Bicycle production cost",
  "5e6a6fe7-0453-4688-973f-352a094d94c7": "Annual salary",
  "5927e5ca-af60-4286-a309-8744fc4c16e5": "Window objective function",
  "ddc8f418-4260-406f-b2c2-5356ab11f44e": "Window area optimization",
  "09fbbf0c-d257-4897-9a76-d84c22eabe89": "Poster objective function",
  "359956e5-526e-404d-8142-933f2fe24792": "Poster area optimization",
  "4df7092c-cd19-4ec0-b164-15b56a1a9deb": "Window domain",
  "3eff8fe4-78dc-43b1-856c-e3d5d1168913": "Sum-of-squares domain",
  "01845bf4-9424-4ff1-be3d-dd437ffbdb15": "Backyard side labels",
  "49f64ff7-4415-4627-a689-6dea850dd159": "Backyard objective function",
  "856c1578-42d0-455d-b08f-9b5b45d33896": "Fencing constraint",
  "b9a690d9-b286-485c-ae84-164aa61521fc": "Solve constraint for y",
  "9fb02874-d2cb-4b93-91d0-1d8bc8af3e04": "Objective function substitution",
  "51288856-7446-4663-afd9-24b8bd931b4d": "Domain right endpoint",
  // Lesson 2 · Applied optimization with bounded domains
  "e59a4f9b-a07a-41d3-8ee6-3e4cd846b8b0": "Critical number",
  "6d736f44-e627-4226-b260-8d3c368abe0c": "Value at the critical number",
  "ed3117e5-ce11-4dbf-a990-55d7963fd3a9": "Global maximum value",
  "877ef8fb-0c1e-4405-8278-80ec54bd5521": "Where the maximum occurs",
  "c4f3cdcf-9f1b-40c3-ac10-ca79c63c9a6f": "Global minimum value",
  "cb1dad33-55cb-4d3f-bc44-bfa4a8e35806": "Where the minimum occurs",
  "c89336ea-8ce0-4485-98e1-ba848a38c428": "Salmon critical number",
  "5e1059b0-4193-4ead-8784-35688c66f65a": "Salmon optimal temperature",
  "b0616d81-1d0c-4730-9d6c-4131f8ed4df8": "Window critical number",
  "1ca0c59d-87d4-4626-acc8-3982bfad30b2": "Window maximum area",
  "7578fb3d-1d9f-418a-9ab6-27e2836c0925": "Window frame length",
  "02699855-e4e1-48be-892a-7679a92b5934": "Backyard critical number",
  "afc2b1d3-d844-4231-8523-fbcc2b86d977": "Backyard area at the critical number",
  "3b1ba2cb-f94d-4594-a0d5-ee549156cd58": "Backyard maximum area",
  "0a9b7ed8-81ee-4f69-838f-a82d4e0bd540": "Backyard dimensions",
};
