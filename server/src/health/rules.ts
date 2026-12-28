// Every numeric threshold in this file is an assumption because the
// assessment brief does not define the exact business thresholds.
//
// These values should be confirmed with the product owner and updated
// based on Lumen's actual business rules.

export const RULES = {
  // Number of days in each reporting period.
  // We compare the latest 90 days against the previous 90 days.
  windowDays: 90,

  coverage: {
    // Coverage of 80% or higher is considered healthy.
    // Example: 24 out of 30 required products = 80%.
    okFrom: 0.8,

    // Coverage of 50% or higher, but below 80%, is a warning.
    // Anything below 50% is considered a risk.
    watchFrom: 0.5,
  },

  cadence: {
    // Minimum number of distinct order dates needed to establish
    // the salon's usual ordering frequency.
    // With fewer than 3 order dates, there isn't enough history
    // to reliably calculate its usual gap between orders.
    minOrderDays: 3,

    // The salon enters the watch level when it is more than
    // 1.5 times its usual ordering gap without placing an order.
    // Example: usual gap = 10 days, overdue by more than 15 days.
    watchAbove: 1.5,

    // The salon enters the risk level when it is more than
    // 2 times its usual ordering gap without placing an order.
    // Example: usual gap = 10 days, overdue by more than 20 days.
    riskAbove: 2,
  },

  dropped: {
    // A product must have appeared across at least 2 distinct
    // earlier order dates before it can qualify as a dropped product.
    // This helps avoid flagging products that were purchased only once.
    minEarlierOrderDays: 2,

    // Having 3 or more dropped products is considered a risk.
    riskFrom: 3,
  },

  revenue: {
    // A revenue decline of 10% or more triggers a warning.
    // Example: previous revenue = £10,000, current revenue = £9,000.
    // Change = (9,000 - 10,000) / 10,000 = -0.10 (-10%).
    watchAtOrBelow: -0.1,

    // A revenue decline of 25% or more triggers a risk.
    // Example: previous revenue = £10,000, current revenue = £7,500.
    // Change = (7,500 - 10,000) / 10,000 = -0.25 (-25%).
    riskAtOrBelow: -0.25,
  },

  tierPence: {
    // Spending thresholds are stored in pence, not pounds.
    // £10,000 = 1,000,000 pence.
    // Spending at or above this amount qualifies for Gold.
    gold: 1_000_000,

    // £5,000 = 500,000 pence.
    // Spending at or above this amount qualifies for Silver.
    // Spending below this amount qualifies for Bronze.
    silver: 500_000,
  },
} as const;
