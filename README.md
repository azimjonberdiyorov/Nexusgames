# NEXUS GAMES — ishga tushirish qo‘llanmasi

Telegram Mini App: shaxmat va shashka, AI, onlayn o‘yin, xonalar, turnirlar, reyting, admin panel. O‘zbek va ingliz tillarida.

## A. Ishga tushirish (bepul, telefonning o‘zida ham bo‘ladi)

### 1-qadam. Telegram bot
1. Telegramda **@BotFather** → `/newbot` → nom va username bering.
2. Bergan **tokenni** saqlang. Uni hech kimga va hech qaysi chatga yubormang.
3. **@userinfobot** ga yozib, o‘zingizning **raqamli ID**ingizni oling (siz OWNER bo‘lasiz).

### 2-qadam. Ma’lumotlar bazasi (Supabase)
1. supabase.com → **New project**. Database parolini saqlang.
2. Yuqoridagi **Connect** → **Session pooler** qatorini nusxalang.
3. Undagi `[YOUR-PASSWORD]` o‘rniga parolingizni qo‘ying. Parolda faqat harf va raqam bo‘lsa oson.

Jadvallarni qo‘lda yaratish shart emas: server o‘zi yaratadi.

### 3-qadam. Kodni GitHub’ga yuklash
1. github.com’da `nexus-games` repozitoriyasini oching (yo‘q bo‘lsa yarating, “Add README”ni belgilang). Iloji bo‘lsa **Private** qiling.
2. **Add file → Upload files** → `nexus-games.zip` → **Commit changes**.
3. **Code → Codespaces → Create codespace on main**.
4. Pastdagi terminalga navbat bilan yozing:

```bash
git switch -c nexus-v1
unzip -o nexus-games.zip && rm nexus-games.zip
npm ci && npm run check
git add -A && git commit -m "NEXUS GAMES v1"
git push -u origin nexus-v1
```

5. GitHub’da **Compare & pull request** → o‘zgarishlarni ko‘ring → **Merge**.

### 4-qadam. Serverga joylash (Render)
1. render.com → GitHub bilan kiring → **New → Blueprint** → `nexus-games`.
2. So‘ralgan qiymatlarni kiriting:

| Nomi | Qiymati |
|---|---|
| BOT_TOKEN | 1-qadamdagi token |
| BOT_USERNAME | bot username (`@`siz) |
| OWNER_TELEGRAM_ID | sizning raqamli ID |
| DATABASE_URL | 2-qadamdagi qator |

`SESSION_SECRET` avtomatik yaratiladi.

3. **Apply**. Tugagach `https://....onrender.com` manzilini oling.
4. `manzil/health` ochilganda `ok` chiqishi kerak.

### 5-qadam. Mini App’ni botga ulash
@BotFather → `/mybots` → botingiz → **Bot Settings**:
- **Configure Mini App → Enable Mini App** → Render manzilini kiriting (taklif havolalari shunga bog‘liq).
- **Menu Button** → xuddi shu manzil.

### 6-qadam. Tekshirish
1. Botga `/start` yozing → tugmani bosing.
2. **Profil** bo‘limida rolingiz `OWNER` bo‘lishi kerak.
3. Ikkinchi telefon/akkaunt bilan: xona yarating, havolani yuboring, o‘ynang.
4. Taslim bo‘lish, internetni 20 soniya o‘chirib yoqish, turnir yaratishni sinab ko‘ring.

## B. Kompyuterda sinash (Node.js 22)

```bash
npm ci
cp .env.example .env      # DEV_AUTH=true, OWNER_TELEGRAM_ID=1 qiling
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
- Baza ulanishi TLS bilan, lekin sertifikat tekshirilmaydi; jiddiy foydalanishdan oldin Supabase CA sertifikatini ulang.

## Tuzilma

```
apps/web        React ilova
apps/server     API, WebSocket, bot, o‘yin serveri, testlar
packages/       shaxmat, shashka qoidalari va umumiy tiplar
supabase/       SQL migratsiya
```
