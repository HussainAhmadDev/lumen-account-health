/** Business thresholds confirmed by the product owner. */
export const RULES = {
  // Coverage, dropped products and revenue use consecutive 90-day windows.
  windowDays: 90,

  coverage: {
    okFrom: 0.8,
    watchFrom: 0.6,
  },

  cadence: {
    // Median of the last six gaps between distinct order days.
    gapCount: 6,
    minOrderDays: 3,
    watchAbove: 1.5,
    riskAbove: 2.5,
  },

  dropped: {
    // 1-2 dropped products are Watch; 3+ are Risk.
    riskFrom: 3,
  },

  revenue: {
    // Compare the unrounded change; exactly -10% is OK and exactly -30% is Watch.
    watchBelow: -0.1,
    riskBelow: -0.3,
  },

  // Calendar-quarter net-spend thresholds, stored in pence.
  tierPence: {
    gold: 1_200_000,
    silver: 600_000,
  },
} as const;
