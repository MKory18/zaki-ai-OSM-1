# DEPLOY LOG — what is merged and waiting for «Redeploy»

The deployer (the owner's own session) reads this file on `main` and deploys each new line. One line per merged PR, newest at the bottom. Only the orchestrator edits this file (so it never conflicts).

A redeploy runs `prisma migrate deploy` at container start (`docker-entrypoint.sh`), so a line marked **migration** applies it. Every migration is additive and has a `rollback.sql` next to it. After each deploy: `https://crm.zakiai.io/api/health` must answer `{"status":"ok","db":"up","scheduler":"alive"}` for 10 minutes.

Rollback point before this log started: `fbb4b5e7`.

| PR | main at merge | What the owner can now see or do | Migration | Deployed? |
|---|---|---|---|---|
| #504 | `a23d245c` | رقم «مع الشحن» والتوزيع الافتتاحي بيطرحوا من الرف نفس الجرد (بوليصة مطبوعة أو انشحن) | no | — |
