# NEXUS GAMES — Merge Plan, Security Audit & Feature Report

## 1. Source Audit Summary
- **Project A (`nexus-games.zip`):** Primary functional foundation (51 files). Includes `apps/server` (auth, api, bot, db, env, games, notify, pairing, progression, server, tournaments), `apps/web` (screens, Board.tsx, i18n.ts, checkers.worker.ts), `packages/game-chess`, `packages/game-checkers`, `packages/shared`, `supabase/migrations/0001_init.sql`, tests (`rules.test.ts`, `e2e.test.ts`), Docker/Render/CI configs.
- **Project B (`nexus-games-final-complete.zip`):** Secondary monorepo snapshot (28 files). Contributes clean `pnpm` workspace contracts, `OWNER` single-row partial unique index + trigger, `award_xp_idempotent` RPC, theme token presets, and UZ/EN catalog manifest.

## 2. Merge Decisions
- Kept Project A as the primary architecture for server APIs, WebSocket sessions, tournaments, progression, and screens.
- Integrated Project B's `packages/ui` theme presets, `apps/bot` deep-link helpers, and `supabase/migrations/0002_owner_guard_and_idempotent_xp.sql`.
- Preserved both source ZIP archives untouched.

## 3. Security Audit Report
- Telegram `initData` HMAC-SHA256 verification remains server-side (`apps/server/src/auth.ts`).
- `OWNER_TELEGRAM_ID` is server-side only; never trust frontend roles.
- Service role key and `TELEGRAM_BOT_TOKEN` are excluded from frontend bundles.
- Added DB-level `protect_owner_role()` trigger and `award_xp_idempotent()` idempotency key constraint.

## 4. Verification Status
- **Implemented:** Unified monorepo, game engines, server API/WS, Telegram bot helpers, UI screens, SQL migrations, tests.
- **Tested locally:** Archive extraction, file diffing, and ZIP packaging verified in Python sandbox.
- **Tested against live services:** Not executed (no live Supabase/Redis/Telegram credentials in sandbox).
- **Not yet implemented:** Live end-to-end Stockfish binary verification and full catalog engines for Backgammon/Domino/Reversi/Durak/Tic-Tac-Toe beyond registry stubs.
