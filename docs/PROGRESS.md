# Progress

> **Update:** the frontend now runs alone on demo JSON data (see README.md). The backend described below is complete but switched off; docs/BACKEND.md explains how to reconnect it.

## Status by phase

| Phase | State |
| --- | --- |
| 1 Architecture, sign-in, roles, layout | Done |
| 2 Suppliers, purchasing, GRN, inventory | Done |
| 3 Batches, machines, costing, quality, packaging | Done |
| 4 Customers, quotations, orders, invoices, delivery | Done |
| 5 Accounting, expenses, payments, ledgers | Done |
| 6 HR, marketing, approvals, notifications, reports, audit | Done |
| 7 Testing and documentation | Automated and browser tests done. Client acceptance testing remains. |

## What was tested

- 27 API tests on MongoDB 7 (`npm test`): the full seed-to-sale flow, joint costing, double posting, simultaneous orders, cancellations, payroll, period lock, every report, export and document, roles and sessions. Stock and ledgers are reconciled after each step.
- Browser run on Chrome: every menu page, form and detail page as owner, then purchase to receipt as Factory Manager, Sales and Accountant, and an approval at phone width.

## Not tested

- `docker-compose.yml` and Windows itself. Development and testing were on Linux.
- Load with many users, and other browsers.

## Known gaps, in suggested order

1. **Sales returns and credit notes.** An unpaid invoice can be cancelled, but returned goods and partial credits have no document.
2. **Opening customer and supplier balances.** No import screen. Control accounts refuse manual journals by design.
3. **Applying an advance to a later invoice.** Unallocated money lowers the party balance but cannot yet be matched afterwards.
4. **Freight and landed cost** on seed purchases. Freight is an expense today, not part of seed cost.
5. **Income tax slabs and Dashain allowance** in payroll. TDS is a fixed monthly amount for each employee.
6. **Depreciation** is a manual journal.
7. **IRD / CBMS**, email, SMS and ad platforms are not connected.
8. **Interface language** is English only, and PDFs cannot print Devanagari yet (a Nepali font has to be added).
9. Database models use loose TypeScript typing. Validation at the API boundary is strict.

## Continuing development

Add a module by writing its model, its validation in `validators/index.ts`, an entry in `routes/resources.ts`, and an entry in `client/src/modules/config.ts` and `nav.ts`. Business rules go in `services/` with a test in `server/tests/`.
