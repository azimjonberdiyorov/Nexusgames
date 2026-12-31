# NEXUS GAMES — Deployment Guide

1. **GitHub:** Push `NEXUS-GAMES-PRODUCTION-CANDIDATE` to your repository (keep `.env` ignored).
2. **Supabase:** Run `0001_init.sql` and review `0002_owner_guard_and_idempotent_xp.sql` in staging before production. Never expose `SUPABASE_SERVICE_ROLE_KEY` to `apps/web`.
3. **Persistent Game Server (`apps/server`):** Deploy via `Dockerfile` or `render.yaml` on a persistent host (Railway, Fly.io, Render, VPS). Set `TELEGRAM_BOT_TOKEN`, `OWNER_TELEGRAM_ID`, `REDIS_URL`, `DATABASE_URL`.
4. **Frontend (`apps/web`):** Deploy on Vercel with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GAME_SERVER_WS_URL`.
5. **Telegram Bot:** Point BotFather Mini App URL to Vercel and configure webhook/polling on the persistent server.
