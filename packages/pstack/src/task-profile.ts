/** Shared by the host action and the stored workflow scripts. */
export const COMPLEXITY = ["trivial", "standard", "hard"] as const;
export const RISK = ["low", "medium", "high"] as const;
export const BUDGET = ["small", "medium", "large"] as const;
export const CLEANUP_POLICIES = ["on-land", "always", "keep"] as const;

export interface PstackTaskProfile {
  complexity?: typeof COMPLEXITY[number];
  risk?: typeof RISK[number];
  budget?: typeof BUDGET[number];
}

/** Forward only owner-supplied constraints, never the rest of a parent's input. */
export function taskFieldsOf({ complexity, risk, budget }: PstackTaskProfile): PstackTaskProfile {
  return {
    ...(complexity && { complexity }),
    ...(risk && { risk }),
    ...(budget && { budget }),
  };
}
