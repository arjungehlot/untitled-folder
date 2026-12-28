# Deployment

## Real first-time setup (no demo data)

1. Use a new, empty database.
2. `npm run setup`, then edit `server/.env`: `NODE_ENV=production`, your `MONGODB_URI`, your `CLIENT_ORIGIN` (for example https://erp.example.com), `COOKIE_SECURE=true`, and `TRUST_PROXY=1` when behind one reverse proxy.
3. `npm run build`
4. `npm --prefix server run init -- owner@yourcompany.com` creates roles, chart of accounts, two warehouses and the owner. It prints a temporary password once.
5. `npm start`. The API also serves the web app, on port 5000.
6. Put it behind HTTPS (Nginx, Caddy or your host's proxy) and keep port 5000 closed to the internet. Keep it running with a service manager such as systemd, or PM2 on Windows.

Run a single instance. The sign-in rate limiter counts in memory, so several instances would each keep their own count.

## Before going live

- [ ] Company PAN, phone and email in System Settings
- [ ] VAT, TDS and SSF rates, and VAT on or off for each item, confirmed with your auditor. In the demo, cake and seed are non-taxable purely as an example.
- [ ] Costing prices and rates replaced with your own
- [ ] Quality limits confirmed against the current DFTQC / Nepal Standard
- [ ] Invoice layout and numbering approved by your auditor. Check whether your turnover requires IRD-approved billing software or CBMS.
- [ ] Opening balances (below)
- [ ] Real users created, each with their own account
- [ ] Backup scheduled, and one restore tested

## Opening balances

- Cash, bank, loans, fixed assets and capital: one journal entry.
- Stock: one Stock Adjustment (increase) per item, with its unit cost. This credits account 5060 Stock Adjustments. Move that total to 3100 Retained Earnings with a journal entry.
- Opening customer and supplier balances have no import screen yet. See PROGRESS.md.

## Backup

`mongodump --uri="<MONGODB_URI>" --gzip --archive=erp-YYYY-MM-DD.gz` every night, copied to another machine. Restore with `mongorestore --uri="<MONGODB_URI>" --gzip --archive=<file> --drop`. Atlas offers scheduled backups on paid tiers.

## MongoDB on Windows

1. Install MongoDB Community Server and mongosh from mongodb.com.
2. Open `C:\Program Files\MongoDB\Server\<version>\bin\mongod.cfg` as administrator and add:
   ```
   replication:
     replSetName: rs0
   ```
3. Restart the "MongoDB Server" service.
4. Run `mongosh` once, then `rs.initiate()`.

## Common problems

| Message | Fix |
| --- | --- |
| MongoDB must run as a replica set | Do the steps above, or use Docker or Atlas |
| connect ECONNREFUSED 127.0.0.1:27017 | MongoDB is not running |
| JWT_ACCESS_SECRET: must be at least 32 characters | Run `npm run setup` |
| Signed out on every refresh in production | `COOKIE_SECURE=true` needs HTTPS |
