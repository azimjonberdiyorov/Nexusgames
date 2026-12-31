# NEXUS GAMES — ishga tushirish qo‘llanmasi

Telegram Mini App: shaxmat va shashka, AI, onlayn o‘yin, xonalar, turnirlar, reyting, admin panel. O‘zbek va ingliz tillarida.

## A. Render + Supabase deployment

Ilova bitta Render web-service sifatida ishlaydi: shu xizmat React frontend, REST API, WebSocket va Telegram botni ishga tushiradi. Frontendni Vercel’ga alohida joylashtirmang. To‘liq ko‘rsatma: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

Render Blueprint (`render.yaml`) orqali repozitoriyani ulang va quyidagilarni maxfiy Render environment variables sifatida kiriting:

| O‘zgaruvchi | Qiymati |
|---|---|
| `BOT_TOKEN` | @BotFather bergan token |
| `BOT_USERNAME` | Bot username, `@` belgisiz |
| `OWNER_TELEGRAM_ID` | OWNER bo‘ladigan Telegram raqamli ID |
| `DATABASE_URL` | Supabase PostgreSQL ulanish URL’i |
| `SESSION_SECRET` | Render avtomatik yaratadi |

`WEBAPP_URL` ixtiyoriy; bo‘sh bo‘lsa server Render bergan `RENDER_EXTERNAL_URL`dan foydalanadi. `DATABASE_CA_CERT` faqat Supabase yoki hosting provayderi maxsus CA sertifikatini talab qilganda ishlatiladi. Yangi bazada server SQL migratsiyalarni versiyalar jadvali orqali bir marta qo‘llaydi. Mavjud bazani ko‘rsatma bo‘yicha baseline qilmasdan ishga tushirmang. BotFather’dagi Mini App va Menu Button URL’larini Render HTTPS manziliga o‘rnating. `/health` `ok` qaytarishi kerak.

## B. Kompyuterda sinash (Node.js 22)

```bash
npm ci
cp .env.example .env      # faqat lokal sinov uchun; DEV_AUTH production’da ishlamaydi
npm run dev
```
`http://localhost:5173/?dev=1` va boshqa oynada `?dev=2`. `DATABASE_URL` bo‘sh bo‘lsa, ichki baza `.data/` da saqlanadi.

`npm run check` — tiplar, lint, testlar va build.

## Muhim cheklovlar

- **Bepul Render** faolliksiz taxminan 15 daqiqada uxlaydi: birinchi ochilish sekin, uxlaganda bot javob bermaydi. Ko‘pchilik uchun ochishdan oldin pullik tarifga o‘ting.
- Server **bitta nusxada** ishlashi kerak (navbat va jonli o‘yinlar xotirada). Kattalashganda Redis kerak bo‘ladi.
- Frontend va server bitta xizmatda (Vercel va Redis ishlatilmagan). Supabase faqat PostgreSQL sifatida ishlatiladi.
- Shashka — **ingliz qoidalari**. Rus shashkasi (damka uzoqqa yuradi, orqaga urish) hali yo‘q.
- AI o‘yinlari o‘yinchi qurilmasida ishlaydi, XP va reyting bermaydi. Lokal o‘yin ham shunday.
- “Ikki mag‘lubiyatli” turnir klassik setka emas: o‘yinchi 2 marta yutqazgach chiqadi. Elimination’da durang bir marta qayta o‘ynaladi, yana durang bo‘lsa qora o‘tadi. Kelmagan o‘yinchi natijasini admin qo‘lda qo‘yadi; raundlar vaqt bo‘yicha avtomatik rejalanmaydi.
- O‘yin rasmlari oddiy belgilar; 3D illustratsiyalar yo‘q. Narda, domino, reversi, durak, X va O — “Tez kunda”.
- Monitoring (masalan Sentry) ulanmagan. Zaxira nusxa: Supabase tarifingizdagi backup imkoniyatini tekshiring yoki vaqti-vaqti bilan `pg_dump` qiling.
- Stockfish GPL-3.0 litsenziyasida (`/stockfish/COPYING.txt`).
- PostgreSQL TLS sertifikatlari tekshiriladi; tekshiruvni o‘chirmang. Zarur bo‘lsa, provayder bergan CA’ni `DATABASE_CA_CERT` orqali bering.

## Tuzilma

```
apps/web        React ilova
apps/server     API, WebSocket, bot, o‘yin serveri, testlar
packages/       shaxmat, shashka qoidalari va umumiy tiplar
supabase/       SQL migratsiya
```
