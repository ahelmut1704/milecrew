# Privacy, retention and logging (engineering practice — not a legal policy)

- **Routes**: raw GPS points live only in `activity_traces` (RLS: reviewers/admins), retained `TRACE_RETENTION_DAYS` (default 90; purge job still to be scheduled — see verification.md). Credit uses time-stamped distance segments without coordinates. No map appears in feeds, crew lists, public pages, share cards, host or sponsor reports.
- **Crew visibility**: display name + progress % + finished flag. Hidden/suspended profiles show as "Runner".
- **Hosts/sponsors**: aggregate counts only; counts 1–4 masked.
- **Evidence uploads**: private storage, short-lived HMAC-signed URLs (`services/storage.ts`).
- **Analytics**: allow-listed properties only; separate from operational tables.
- **Logs**: API errors log only the message; emails are masked in the dev outbox log; no tokens or request bodies are logged. Recipient addresses are cleared from delivered non-auth messages.
- **Export**: `/api/me/export` (JSON, includes own traces).
- **Deletion** (`privacy.deleteAccount`): deletes activities (cascade: traces, evidence, credits, appeals, decisions), sessions, consents, preferences, crew memberships, queued messages; profile anonymized; email removed and replaced by a salted hash. **Kept**: enrollments, payment intents, ledger lines, settlements, payouts and audit entries needed for settlement and audit, linked only to the pseudonymous user id. Product events lose their user link.
- **Consent**: terms/privacy at signup, rules version per join, marketing email opt-in recorded separately (default off). Reminders are separate from marketing and can be turned off; quiet hours defer reminders.
