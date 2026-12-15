/** Compare provenance when available. Legacy seats without vendor retain installation isolation. */
export function independent(a: { harness: string; vendor?: string }, b: { harness: string; vendor?: string }): boolean {
  return a.vendor && b.vendor ? a.vendor !== b.vendor : a.harness !== b.harness;
}
