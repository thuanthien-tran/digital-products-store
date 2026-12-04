# CAPYGO STORE — INCIDENT RESPONSE & BACKUP RECOVERY PLAN

## 1. Incident Response Playbooks

### A. Suspected Secret / API Key Leak
1. **Contain (0–15 min):** Immediately rotate affected secret (`JWT_SECRET`, `SEPAY_WEBHOOK_KEY`, `ENCRYPTION_SECRET`, `MUSE_WORKER_SECRET`, provider API keys) in `/var/www/capygo/.env` and restart `capygo-web` & `muse-worker`.
2. **Audit:** Check `git log`, Nginx access logs, and provider wallet transaction history (AccGiaRe/ShopTool/FatCat) for unauthorized orders.
3. **Note on `ENCRYPTION_SECRET` rotation:** Re-encrypt `ProviderConnection.apiKeyEncrypted` before removing the old key.

### B. Suspected Admin Account Takeover
1. **Contain:** Rotate `JWT_SECRET` + change Admin password + restart `capygo-web` (immediately evicts all active sessions).
2. **Investigate:** Review recent orders, product price changes, serial deletions, and `ProviderConnection` URLs (check for altered webhook/provider endpoints).

### C. Payment Fraud / Unauthorized Fulfillment
1. **Contain:** Temporarily disable `SEPAY_WEBHOOK_KEY` or pause fulfillment while inspecting `Payment` vs actual SePay bank statement.
2. **Reconcile:** Match every `Payment.transactionId` against SePay dashboard; mark fraudulent orders `cancelled` and revoke/flag compromised stock serials as `defective`.

### D. Database Compromise / Loss
1. **Contain:** Stop `capygo-web` and `muse-worker`, preserve a forensic copy of `/var/lib/capygo/store.db`.
2. **Recover:** Restore latest verified encrypted backup, rotate all secrets/API keys, and notify affected users if PII was exposed.

---

## 2. Backup & Disaster Recovery Plan (Target RPO <= 24h, RTO <= 30m)

1. **Automated Daily SQLite Safe Backup (Cron on VPS):**
   - Use `sqlite3 /var/lib/capygo/store.db ".backup '/var/backups/capygo/store-$(date +%F).db'"` (never raw `cp` while SQLite WAL is active!).
   - Encrypt backup archive with `gpg` or `age` before syncing offsite (Cloudflare R2 / Backblaze B2 / S3).
   - Retain 7 daily + 4 weekly backups; set local backup dir `chmod 700`.
2. **Backup Scope:** `/var/lib/capygo/store.db`, `/var/www/capygo/public/uploads` (and future `storage/private`), `/etc/nginx/sites-available/*`, systemd unit file (exclude `.env` from unencrypted backups — store secrets in a password manager).
3. **Monthly Restore Drill:** Restore backup into an isolated local/staging directory, run `PRAGMA integrity_check;`, and verify row counts for `Order`, `Payment`, `Serial`, and `Product`.
