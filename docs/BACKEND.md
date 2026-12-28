# Running with the real backend

The app currently runs on demo JSON files. The backend in `server/` is complete but switched off. To connect it:

1. `client/src/lib/api.ts`: remove the `adapter` line, uncomment the two BACKEND blocks, and remove the demo `refreshSession`.
2. `client/vite.config.ts`: uncomment the BACKEND line and remove the one above it.
3. `client/src/pages/Login.tsx`: replace the role list with an email and password form (the call to make is in the comment). In `Layout.tsx`, sign-out should call `/auth/logout`.
4. `client/src/components/PdfViewer.tsx` works as is; it will show the server's PDF.
5. Follow the steps below.

The dashboard needs extra fields (`flow`, `todo`, `pipeline`, `batches`, `customers`, `payable`, `expenses`, `activity`) from the server's dashboard service. `client/src/demo/server.ts` shows how each is calculated. Until then those panels stay hidden.

Manufacturing ERP for Himalaya Food Industry Pvt. Ltd. (Himalaya Pure Oil), Janakpur.
React + TypeScript web app, Express + TypeScript API, MongoDB.

## Run it on your computer

You need [Node.js](https://nodejs.org) 20.19 or newer, and MongoDB 6 or newer running as a replica set. The easiest ways to get MongoDB:

- **Docker Desktop**: `npm run backend:db` starts it for you.
- **MongoDB Atlas** (free cloud tier): put its connection string in `server/.env` as `MONGODB_URI`, with a database name such as `/himalaya_erp`.
- **MongoDB installed on Windows**: see "MongoDB on Windows" in `DEPLOYMENT.md`.

In a terminal, inside this folder:

```
npm run backend:setup      installs everything and creates server/.env
npm run backend:db         starts MongoDB with Docker (skip if you use Atlas or a local install)
npm run backend:seed       loads the demo data
npm run backend:dev        starts the system
```

Open http://localhost:5173

## Demo sign-ins

Password for all of them: `Himalaya@2083`

| Role | Email |
| --- | --- |
| Owner / Super Admin | owner@himalayapureoil.example |
| Factory Manager | factory@himalayapureoil.example |
| Accountant | accounts@himalayapureoil.example |
| Marketing & Sales Executive | sales@himalayapureoil.example |
| Digital Marketing Manager | marketing@himalayapureoil.example |

These exist only in the demo data. Never load it into the real system; `DEPLOYMENT.md` explains the real first-time setup.
To erase the database and load fresh demo data: `npm --prefix server run seed -- --reset`

## A five-minute tour

1. Sign in as **Factory Manager**. Open Production Batches, choose the batch in progress, press Complete batch, enter outputs and use Preview costing.
2. Record its quality check, then press Pack this oil.
3. Sign in as **Sales**, create a sales order and confirm it. Stock is reserved.
4. Sign in as **Owner** and open Approvals. Seven requests are waiting.
5. Open Reports, then Ledger Reconciliation. Every line should say Matched.

## Folders

- `server/` API, business rules, database models, demo data and tests
- `client/` web app
- `` architecture, deployment and progress

`npm test` runs the workflow tests against a separate database named `himalaya_erp_test`, which it erases each time.
