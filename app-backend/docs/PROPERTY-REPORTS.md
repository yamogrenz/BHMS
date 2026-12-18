# KALIrent reports for Objective 5

Owners can use **Dashboard → Reports** to see all their properties or select one property. A manager with **Full management access** can use **Property team → Reports** for the selected property. Custom access to individual records does not grant report access.

Choose **Occupancy**, **Reservations** or **Financial**. Set **From** and **Through** to an inclusive range of 1 to 12 months. Valid filter changes apply automatically. The default is six months ending this month. Dates follow Philippine time. The current month includes only records up to the report time.

Reports check for updates every 15 seconds while the tab is visible and when you return or reconnect. Updates keep your current table page when it still exists. If the connection drops, the header indicates that the last available figures are on screen while the app retries.

## What the reports measure

| Report | How to read it | Example decision |
| --- | --- | --- |
| Occupancy | Current occupied slots divided by total monthly rental capacity. Future leases, pending lease invitations, confirmed reservations awaiting leases and payment holds appear separately. Unused slots in maintenance or unavailable rooms are blocked. | Check which rooms have space before accepting another request. Confirm availability for the requested dates in Bookings. |
| Reservations | Requests submitted during the selected months, grouped by their current status. Conversion equals accepted requests divided by all requests, including pending and cancelled requests. Accepted includes confirmed, checked-in and completed bookings. Direct lease entries are excluded. | Compare **Room demand** with capacity. A room with many requests and few approvals may need a closer look. |
| Financial | Verified payments grouped by payment month. Collections add rent and transient stays, utilities, monthly reservation advances and other receipts. Deposits are shown separately. Test, pending and refunded payments are excluded. | Compare collections by property, then check the current outstanding rent before following up with tenants. |

**Time limits.** The occupancy trend reconstructs occupied monthly slots from lease dates at each month-end, or today for this month. The move-out date is excluded. Changes to lease dates can affect earlier counts. Historical capacity snapshots are unavailable, so the percentage and available slots describe today. Transient stays appear in reservations and collections but do not count toward monthly room occupancy.

Outstanding and overdue rent always cover the current billing month for active leases, even when viewing earlier collections. Overdue rent is part of outstanding rent. Collections measure receipts and do not deduct operating expenses.

## Checking a report during a capstone demonstration

1. Choose a property and month with known records. Open **Properties** and **Rooms** or **Room demand** to compare totals with individual records.
2. For a five-slot room with two occupied slots and one reservation, expect 40% occupancy and two available slots if the room is open. A pending request alone does not hold a slot.
3. With three accepted requests and one declined request, expect four requests and 75% conversion. With no requests, conversion is undefined and displays a dash.
4. With ₱1,000 in rent, ₱200 in utilities and ₱500 in security deposits, expect ₱1,200 in collections and ₱500 in deposits.
5. Choose **Monthly trend** for exact values. Select **Export Excel** to refresh access and download all pages of the selected report as a workbook. Compare the **Summary**, **Properties**, **Rooms** or **Room demand**, and **Monthly trend** sheets. If a record changed before export, use the updated figures on screen.

The server reads the report in one read-only database transaction through `GET /api/reports`. No additional migration is needed. Calculation and access checks are in `tests/integration/property-reports.test.js` and the Angular `reports/report-data.spec.ts` tests.
