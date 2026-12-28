# Architecture

## Shape

```
client (React)  ->  /api (Express)  ->  services (business rules)  ->  MongoDB (transactions)
```

- `server/src/routes/resources.ts` lists every module: model, permission, validation, search, export and actions.
- `server/src/controllers/resource.ts` gives each one list, view, create, edit, delete, export and action endpoints.
- `server/src/services/` holds all business rules. Nothing outside it changes stock or ledgers.
- `server/src/validators/` checks every request body.
- `client/src/modules/config.ts` describes each screen. Shared list, form and detail pages draw it, which keeps the interface consistent. Batch completion, quality, dashboard, reports, settings and users have their own pages.

## Rules the system enforces

| Rule | How |
| --- | --- |
| Stock and ledger never disagree | Both are written in one database transaction. Each cost layer stores its remaining value, so FIFO rounding cannot drift. |
| Nothing posts twice | A unique index on source document and event, plus status checks and idempotency keys for repeated clicks. |
| No overselling | Every movement writes the same stock-level row, so simultaneous orders conflict and one is retried, then refused. |
| Posted entries are permanent | Corrections are reversing entries. |
| Nobody approves their own request | Checked on the server. The owner is exempt. |
| Permissions | Read from the database on every request. Cost and salary fields are removed for roles that may not see them. |

## Postings

| Event | Debit | Credit |
| --- | --- | --- |
| Goods receipt approved | Inventory | Goods received not invoiced |
| Purchase invoice posted | Goods received not invoiced, input VAT, price variance | Accounts payable |
| Purchase return | Payable (or goods received not invoiced) | Inventory, input VAT |
| Batch started | Work in progress | Raw material |
| Batch completed | Work in progress, then bulk oil and cake | Production costs absorbed, then work in progress |
| Packaging completed | Finished goods | Bulk oil, packaging material, production costs absorbed |
| Dispatch (or delivery) | Cost of sales | Inventory |
| Sales invoice | Accounts receivable | Sales, output VAT |
| Customer receipt | Cash or bank, TDS receivable | Accounts receivable |
| Supplier payment | Accounts payable | Cash or bank, TDS payable |
| Expense | Expense, input VAT | Cash or bank, TDS payable |
| Payroll approved, then paid | Salaries, SSF; then salaries payable | Salaries, TDS and SSF payable; then bank |

"Production costs absorbed" offsets the factory wages, power and upkeep that were expensed when paid, so they are not counted twice.

## Oil and cake costing

Batch cost = seed (actual FIFO cost) + labour and overhead per kg of seed + electricity and maintenance per machine hour.

Oil share = oil sales value / (oil sales value + cake sales value). Cake receives the remainder, so the two always equal the batch cost. Normal wastage is carried by the good output.

Example: cost 1,30,000; oil 360 kg at 355 = 1,27,800; cake 600 kg at 48 = 28,800. Oil share 81.61% = 1,06,091.95 (294.70 per kg, 268.18 per litre at 0.91 kg/L). Cake = 23,908.05 (39.85 per kg).

System Settings can switch to net realisable value or weight. Finished batches keep the cost they were posted with.

## Tax

VAT and TDS are recorded and reported here and filed by hand. `server/src/services/taxGateway.ts` is the single place where an IRD / CBMS connection would be added. **Nothing is connected today.**

## Dates and numbers

Business dates are stored as plain calendar days. Bikram Sambat dates and the fiscal year (from 1 Shrawan) are calculated from them. Document numbers restart each fiscal year, for example SI-8384-00001. A tax invoice number is issued only when the invoice is posted.
