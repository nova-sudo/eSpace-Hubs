# REQ-042 · Order history export

> Illustrative example. The client, people and numbers are made up.

## 0. Source and driver

- Client / contact: Acme Retail · Dana (operations lead)
- Captured by · date: Abdelrahman · 4 Oct 2026
- Channel: call
- Exact words:
  > "Customers should be able to download their order history."
- Business driver: fewer support requests from customers who need their orders for accounting
- How we will know: "send me my orders" tickets per month · support tool tag · target to agree with Dana
- If we do nothing: support keeps sending the files by hand

## 1. Clarify

| # | What is unclear | Question asked | Answer | Status |
| --- | --- | --- | --- | --- |
| 1 | "download": which format? | CSV, PDF or both? | CSV only | answered |
| 2 | "history": how far back? | All time or a range? | Chosen range, 12 months by default | answered |
| 3 | "customers": guests too? | Signed-in only? | Signed-in only | answered |
| 4 | How large can it get? | Largest account today? | – | open |

| # | Assumption | Who confirms | By when |
| --- | --- | --- | --- |
| A1 | 10,000 rows covers every normal account. Above that, we ask for a shorter range | Dana | Before 042.3 starts |

## 2. Classify

- Type: [x] new feature
- Surface: [x] component, on the existing Orders page
- Roles affected: signed-in customers, own orders only. Guests must not have access
- Priority: client says high · team says medium
- Out of scope: PDF, scheduled exports, admin exports, background jobs

## 3. Decompose

| Module | Single responsibility | New or existing | Depends on | Owner |
| --- | --- | --- | --- | --- |
| Export endpoint | Return a CSV for a date range | new | – | BE |
| useOrderExport | Call the endpoint and report the result | new | Export endpoint | FE |
| DateRangePicker | Choose start and end dates | existing | – | FE |
| ExportButton | Start the export and show its state | new | useOrderExport, DateRangePicker | FE |

| Source | What we assume about it | If that is wrong |
| --- | --- | --- |
| Orders API | Every order has a date and a currency | Leave the cell blank; never drop the row |
| Product names | May contain commas, quotes and Arabic text | Quote every field and save as UTF-8 |

## 4. Tasks

### REQ-042.1 · Return orders as CSV

- Module: Export endpoint
- Type: data
- What it does: returns the signed-in customer's orders for a date range as a CSV file
- States: [x] default [x] empty [x] error [x] invalid input [x] forbidden · ~~loading, out of date, partial data, small screen~~ (no screen)
- Inputs and API contract: `GET /orders/export?from=<date>&to=<date>` → `text/csv`
- Limits: 10,000 rows. Above that, `413 export_too_large`
- Acceptance criteria:
  - Given orders in range, when the endpoint is called, then the CSV has one row per order and a header row
  - Given no orders in range, when it is called, then the CSV has only the header row
  - Given an end date before the start date, when it is called, then it returns `400 invalid_range`
  - Given a guest, when they call it, then it returns `401`
  - Given another customer's orders exist, when it is called, then none of them appear
  - Given an order without a currency, when it is exported, then the row is kept and the cell is blank
  - Given a product name with a comma or Arabic text, when the file is opened, then the name is intact
  - Given 10,001 rows, when it is called, then it returns `413 export_too_large`
- Depends on: –
- Design: not needed
- Estimate: 3
- Done when: [ ] tests [ ] docs [ ] reviewed

### REQ-042.2 · Connect the page to the export

- Module: useOrderExport
- Type: integration
- What it does: requests the file, starts the download and reports loading, success or the reason for failure
- States: [x] default [x] loading [x] error [x] forbidden · ~~empty, invalid input, out of date, partial data, small screen~~ (handled in 042.1 and 042.3)
- Inputs and API contract: `useOrderExport({ from, to })` → `{ start, status, error }`
- Limits: one export at a time
- Acceptance criteria:
  - Given a valid range, when `start` is called, then status goes from loading to done and the file downloads
  - Given an export is running, when `start` is called again, then no second request is sent
  - Given the server fails, when the reply arrives, then `error` holds a code the button can explain
  - Given the session has expired, when `start` is called, then the user goes to sign-in and returns to Orders
- Depends on: 042.1
- Design: not needed
- Estimate: 2
- Done when: [ ] tests [ ] docs [ ] reviewed

### REQ-042.3 · Add the export button to Orders

- Module: ExportButton
- Type: UI
- What it does: a button beside the date range that exports the chosen range
- States: [x] default [x] empty [x] loading [x] error [x] invalid input [x] forbidden [x] small screen · ~~out of date, partial data~~ (the file is built fresh each time)
- Inputs and API contract: `{ from, to, orderCount }` plus `useOrderExport`
- Limits: explains the 10,000-row limit when it is reached
- Acceptance criteria:
  - Given orders in range, when the customer clicks Export, then the CSV downloads
  - Given no orders in range, when the page loads, then the button is disabled and the reason is shown
  - Given an export is running, when the customer looks at the button, then it shows progress and cannot be clicked
  - Given the export fails, when the error arrives, then "Couldn't export. Try again" appears and the button is active
  - Given the range is too large, when they click Export, then the message asks for a shorter range
  - Given an end date before the start date, when it is chosen, then the button is disabled and the date field explains why
  - Given a guest, when they open Orders, then the button is not there
  - Given a 380px screen, when the page loads, then the button sits under the date range at full width
- Non-functional exceptions: focus returns to the button after the download
- Depends on: 042.2, 042.4
- Design: Orders v3 · 2 Oct 2026
- Estimate: 3
- Done when: [ ] tests [ ] accessibility check [ ] analytics `orders_export_clicked` [ ] docs [ ] reviewed

### REQ-042.4 · Default the date range to 12 months

- Module: DateRangePicker
- Type: state
- What it does: opens Orders with the last 12 months selected
- States: [x] default [x] invalid input · ~~others unchanged~~
- Inputs and API contract: existing component, new default value
- Limits: –
- Acceptance criteria:
  - Given a first visit, when Orders opens, then the range is the last 12 months, ending today
  - Given the customer changed the range, when they export, then the file matches the chosen range
- Depends on: –
- Design: Orders v3 · 2 Oct 2026
- Estimate: 1
- Done when: [ ] tests [ ] reviewed

## 5. Traceability

| Clause of the request | Module | Task | Criterion | Test |
| --- | --- | --- | --- | --- |
| "Customers" (signed-in only) | Endpoint, ExportButton | 042.1, 042.3 | Guest cases, other customer's orders | orders-export.api, export-button |
| "download" (CSV) | Endpoint, useOrderExport | 042.1, 042.2 | One row per order; file downloads | orders-export.api, use-order-export |
| "their order history" (range) | DateRangePicker, ExportButton | 042.3, 042.4 | 12-month default; chosen range | date-range, export-button |

## 6. Ready to start

- [x] Every open question is answered or listed as an assumption (question 4 is A1)
- [x] Every state is ticked with a criterion or struck out
- [x] Every task is 5 points or less (total 9)
- [ ] Client confirmed scope: pending
- [ ] Tech lead reviewed: pending

## 7. Change log (after sprint start)

| Date | What was added | Kind | Bottleneck (1-9) | Where it went |
| --- | --- | --- | --- | --- |
| *example* | Dana asks for PDF too | new request | 2 | new ticket |
