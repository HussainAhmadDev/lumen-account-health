// Every number the brief does not give lives here. These are ASSUMPTIONS (see NOTES.md):
// replace them with the product owner's answers.
export const RULES = {
  windowDays: 90,
  coverage: { okFrom: 0.8, watchFrom: 0.5 },
  cadence: { minOrderDays: 3, watchAbove: 1.5, riskAbove: 2 },
  dropped: { minEarlierOrderDays: 2, riskFrom: 3 },
  revenue: { watchAtOrBelow: -0.1, riskAtOrBelow: -0.25 },
  tierPence: { gold: 1_000_000, silver: 500_000 },
} as const;
