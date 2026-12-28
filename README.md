# Himalaya Food Industry ERP (frontend demo)

React + TypeScript frontend for Himalaya Food Industry Pvt. Ltd., running on demo data. No backend, database or password is needed.

## Run it

You need [Node.js](https://nodejs.org) 20.19 or newer. In a terminal, inside this folder:

```
npm run setup
npm run dev
```

Open http://localhost:5173 and choose a role.

## Put it online with Vercel

1. Push this whole folder to a GitHub repository.
2. On vercel.com choose **Add New > Project** and import that repository.
3. Change nothing and press **Deploy**. `vercel.json` already holds the build settings. No environment variables are needed.

Setting **Root Directory** to `client` also works. To deploy from a terminal instead, run `npx vercel --prod` in this folder.

This is still the demo: there is no password, so anyone with the link can open it, and what each person adds stays in their own browser. Do not enter real business data until the backend is connected.

## Demo data

- The data is in `client/src/demo/data/*.json`, one file for each kind of record. Edit a file and the page reloads with it.
- Forms and buttons work. What you add or change is kept in your browser. To go back to the original data, open the profile menu and choose **Reset demo data**.
- Stock, balances, approvals and ledgers of saved journals are calculated live. The financial statements and most other reports are saved examples and do not change with new entries.

## Where things are

| Path | What |
| --- | --- |
| `client/src/pages`, `client/src/components` | Screens and building blocks |
| `client/src/modules/config.ts` | Columns, filters and form fields of every module |
| `client/src/index.css` | Colours and fonts |
| `client/src/demo` | Demo data and the code that answers instead of the backend |
| `server` | The complete backend, switched off for now. See `docs/BACKEND.md` |
