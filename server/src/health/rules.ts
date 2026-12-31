/** Business thresholds confirmed by the product owner. */
export const RULES = {
  // Coverage, dropped products and revenue use consecutive 90-day windows.
  windowDays: 90,

  coverage: {
    // 80% and above is healthy; 60% to below 80% is watch; below 60% is risk.
    okFrom: 0.8,
    watchFrom: 0.6,
  },

  cadence: {
    // Confirmed by the owner.
    gapCount: 6,
    minOrderDays: 3,
    // Above 1.5x through 2.5x is watch; above 2.5x is risk.
    watchAbove: 1.5,
    riskAbove: 2.5,
  },

  dropped: {
    // One or two dropped products is watch; three or more is risk.
    riskFrom: 3,
  },

  revenue: {
    // Strict percentage thresholds: exactly 10% is healthy; exactly 30% is watch.
    watchAbovePercent: 10,
    riskAbovePercent: 30,
  },

  // The owner confirmed calendar-quarter net-spend thresholds, stored in pence.
  tierPence: {
    gold: 1_200_000,
    silver: 600_000,
  },
} as const;
