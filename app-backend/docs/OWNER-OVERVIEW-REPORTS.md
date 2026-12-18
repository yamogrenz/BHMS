# Owner overview reports

For dedicated occupancy, reservation and financial reports, see the [Objective 5 reporting guide](PROPERTY-REPORTS.md).

The owner overview uses the existing authenticated, owner-scoped property,
room, payment, lease, booking, and visit endpoints. No migration or reporting
credentials are required. Restart the backend after updating so payment
responses include stable property and room identifiers.

## Definitions

- **Rent & other collections:** paid rent, utility, and other receipts within
  the selected Philippines calendar month. Security deposits are separate.
- **Collection trend:** the selected month and the preceding five months.
  Open “View chart data” for exact figures. The current month is month-to-date;
  the comparison is against the entire previous month.
- **Payment date:** `paid_at`, falling back to `created_at` for legacy records.
  This is not the billing month. Pending, failed, refunded, test-mode, malformed,
  and future-dated paid records do not count as collections.
- **Current rent outstanding / overdue:** server-calculated balances for the
  current billing month, regardless of the selected collection month. These
  are not all-time arrears. Incomplete billing data is shown as unavailable.
- **Active monthly rent:** the monthly rate total for currently effective
  active leases; future, ended, cancelled, and unclaimed leases are excluded.
  It is a contracted run rate, not collected cash.
- **Filled / reserved slots:** total capacity minus available slots, using the
  inventory API's lease-based capacity values. Unknown availability is never
  inferred from a room's status. Maintenance rooms may have non-bookable slots.
- **Property performance:** selected-month collections, grouped by property ID,
  alongside live room availability. Legacy records use a lease/room join or an
  unambiguous property name. Unassigned receipts remain in portfolio totals.

## Export and limitations

The dashboard refreshes automatically every five seconds while the browser tab
is visible. An in-flight owner refresh is allowed to finish before another is
started. The last completed report remains visible during background updates;
once a batch finishes, failed sources are clearly marked unavailable. There is
no manual Refresh button. The existing timer is cleared on dashboard teardown.

The desktop overview shows compact summary cards, three report panels, and an
attention strip. Exact chart figures, property performance, and definitions open
in a native modal dialog, preserving keyboard focus and keeping the default
desktop view compact. Phones and unusually short windows retain natural
scrolling so content is never clipped or made inaccessible.

“Export CSV” downloads a spreadsheet-safe property summary, portfolio totals,
and current balance snapshot. It performs no account or database writes and
does not include tenant contact information. It is disabled while required
sources are loading or failed.

This is a collection report, **not a profit, tax, or net cash-flow statement**.
Expenses and refunds by settlement date are not recorded here. A refunded
payment's original receipt is excluded entirely; no separate dated refund
ledger is available. Deposit collections are not income or a deposit-liability
balance. Current capacity and balances are not historical month-end snapshots.

Checks: frontend overview calculation/interface/loading tests, backend tests,
and `node tests/browser/responsive-layout.cjs --owner-overview-only` using mocked APIs.
