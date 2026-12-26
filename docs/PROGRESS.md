# Digital Khata — Migration & Database Progress

Last updated: 2026-12-26

## Confirmed Decisions (Phase 0)
- **Existing Stack Preserved:** React 19, Vite 6, TypeScript, Tailwind CSS v4, Express/Node (`node --watch`), shared helpers in `shared/` (`money.ts`, `phone.ts`, `schedule.ts`).
- **Business Rules Source:** `docs/SRS.md` / pasted SRS v1.0 wins for business logic; existing codebase wins for tech stack.
- **Password Reset (SRS-002):** Support both email recovery link and 6-digit OTP via Supabase Auth email template; WhatsApp OTP stays disabled until written Meta policy clearance & WhatsApp Business connection (Priority C).
- **Web Push Notifications:** Required by owner (`device_tokens` included in Phase 4; Web Push / FCM setup will be confirmed in Phase 6).
- **Edit Security & Audit:** Keep `opening_balance_edit` in `transaction_audit` (`account_id` + nullable `transaction_id`) and `app_pin_hash` in `business_settings`; require App PIN verification before editing opening balance or entries.
- **Existing Local Data (`data/khata.db`):** Contains 2 users (`zeeshan@khata.pk`, `huzaifakhan8042@gmail.com`), 7 accounts, 11 transactions. Migration/backup plan to be confirmed before switching data layer in Phase 5.

## Phase Status
- [x] **Phase 0 – Audit Existing App:** Completed (codebase, SRS, PRD audited; 0 files modified during audit).
- [x] **Phase 1 – GitHub:** `.gitignore` and `docs/PROGRESS.md` committed to `huzaifakhan8042/HisaabKrlo`; working branch `feat/supabase-backend` created.
- [ ] **Phase 2 – Supabase Connection:** Pending.
- [ ] **Phase 3 – Database Design (`docs/DATABASE.md`):** Pending.
- [ ] **Phase 4 – Schema & Security (`supabase/migrations/`):** Pending.
- [ ] **Phase 5 – Connect App to Supabase:** Pending.
- [ ] **Phase 6 – Reminders & Notifications:** Pending.
- [ ] **Phase 7 – Tests & Handover:** Pending.
