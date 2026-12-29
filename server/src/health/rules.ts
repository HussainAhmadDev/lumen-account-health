/** Business thresholds confirmed by the product owner or still awaiting confirmation. */
export const RULES = {
  // Coverage, dropped products and revenue use consecutive 90-day windows.
  windowDays: 90,

  coverage: {
    // The brief does not specify these coverage percentages.
    okFrom: 0.8,
    watchFrom: 0.5,
  },

  cadence: {
    // Confirmed by the owner.
    gapCount: 6,
    minOrderDays: 3,
    // The brief and the owner's reply do not define these severity multipliers.
    watchAbove: 1.5,
    riskAbove: 2,
  },

  dropped: {
    // The brief and the owner's reply do not define the risk count threshold.
    riskFrom: 3,
  },

  revenue: {
    // The brief and the owner's reply do not define the percentage thresholds.
    watchAtOrBelow: -0.1,
    riskAtOrBelow: -0.25,
  },

  // The owner confirmed calendar-quarter net-spend thresholds, stored in pence.
  tierPence: {
    gold: 1_200_000,
    silver: 600_000,
  },
} as const;
