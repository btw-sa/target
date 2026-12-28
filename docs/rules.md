# Rules of the BTW Target system

Agreed with the Operations Manager on 28 December 2026. Every number below is a setting the
management can change on the Settings screen; the code holds only the defaults
(`DEFAULT_SETTINGS` in `src/engine.js`). Each change is logged with who, when, the old and the new value.

## 1. Monthly target per branch

```
target = (30% × same month last year + 70% × previous month) × (1 + 10%)
```

- Sales are net, before VAT, from Foodics. Basis: all channels (setting: cashier only).
- **No sales a year ago** (new branch): 100% of the previous month.
- **Previous month closed or abnormal**: the last month the branch was fully open is used instead.
- **Previous month not finished yet**: its sales are projected to the full month (only for previews;
  the official target is set after the month closes).
- **Calendar entries** per branch and month, entered by an admin with a reason:
  - `closure` (whole month or days `fromDay`–`toDay`): no target for a fully closed month; a partly
    closed month's target is scaled by open days.
  - `abnormal`: the month is not used as a base for later targets.
  - `factor`: a season multiplier (Ramadan, Eid…).
  - `manual_target`: the management sets the target by hand.

## 2. Score out of 100 (the old scheme)

| Item | Points | Full | Half | Zero |
|---|---|---|---|---|
| Sales vs target | 35 | ≥ 100% | ≥ 90% | below |
| Dessert + bakery + sandwich share | 20 | ≥ share target | above the base share | otherwise |
| Complaints ÷ orders | 15 | ≤ 0.50% | ≤ 0.75% | above |
| Inspection, lowest visit of the month | 10 | ≥ 90% | ≥ 85% | below / no visit |
| Mystery shopper, lowest visit | 5 | ≥ 90% | ≥ 85% | below / no visit |
| Online training completion | 10 | weight × completion, if ≥ 80% | | below 80% |
| Violations (staff-caused, not voided) | 5 | none | one | two or more |

- Share target = (30% × last year's share + 70% × previous month's share) + 2 percentage points.
- A **major staff-caused violation cancels** the month's payout. Violations are never deleted:
  they can be voided with a reason, and stay in the record.

## 3. Payout

```
eligible  = achievement ≥ 95% and no cancelling violation
pool      = month sales × 1% × score%            (only if eligible)
points    = branch manager 2, each staff member 1, central kitchen 1 (whole team), roastery 0.5
paid      = pool ÷ total points × each one's points × payout %
```

- The **payout %** (0–100) is set by the Operations Manager per branch and month, and applies to
  everyone in the split. The part not paid stays with the company.
- Staff are entered as a count only; the split is equal between them.
- Each paid line is rounded down to the riyal (setting), so the total never exceeds the pool.
- Achievement bands can multiply the pool (setting `payout.tiers`; default one band from 95%).

## 4. Month lock

After the management approves the statement, the month is locked: a snapshot of every branch's
numbers is stored and does not change when settings or inputs change. Unlocking needs special
permission and a reason, and is logged.

## 5. Forecast

- Expected close = sales so far ÷ days passed × days in month; with daily sales, weighted by weekday.
- Pessimistic and optimistic bands from the spread of daily sales.
- Amount needed per day to reach 95% and 100% of the target.
