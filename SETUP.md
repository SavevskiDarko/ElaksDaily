# Elaks Ops — Setup (once, ~30 minutes)

The package contains:

```
index.html                      the whole app
sw.js                           service worker (offline + push)
manifest.json                   PWA install config
icon-192.png / icon-512.png     app icons
Ponuda_TEMPLATE.docx            your tagged offer template  ← put it here
supabase/migrations/            the database, as migration files
supabase/EXPECTED.md            what the database must contain, generated from the code
supabase/functions/push/index.ts   push notification sender
```

> **Before a first install can work, the database has to be in this repository.**
> Right now it is not — it lives only inside the Supabase project, and step 2
> below cannot run without it. See `supabase/migrations/README.md`; it is one
> command, and it is the single most important thing in this file.

## 1. Supabase project (free tier is enough)

1. Go to https://supabase.com → New project. Pick a region close to Macedonia (eu-central).
2. Apply the schema. From the project folder, with the Supabase CLI installed:

   ```bash
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```

   This needs `supabase/migrations/` to contain the schema. If it is empty, stop
   and read `supabase/migrations/README.md` — the schema has not been captured
   from the live project yet, and there is nothing here to apply.
3. **Authentication → Users → Add user** → your email + a strong password. This is your login.
4. **Project Settings → API** → copy the **Project URL** and the **anon public key**.

## 2. Configure the app

Open `index.html`, find the `CONFIG` block near the top of the script, and paste:

```js
SUPABASE_URL: "https://xxxx.supabase.co",
SUPABASE_ANON_KEY: "eyJ...",
VAPID_PUBLIC_KEY: "",        // filled in step 3
```

## 3. Push notification keys (VAPID)

On any machine with Node:

```bash
npx web-push generate-vapid-keys
```

- Put the **public key** into `CONFIG.VAPID_PUBLIC_KEY` in index.html.
- Keep the private key for the next step.

## 4. Deploy the push function

Install the Supabase CLI (https://supabase.com/docs/guides/cli), then from the project folder:

```bash
supabase login
supabase link --project-ref <your-project-ref>
supabase secrets set VAPID_PUBLIC_KEY="<public key>" VAPID_PRIVATE_KEY="<private key>" VAPID_SUBJECT="mailto:you@example.com"
supabase secrets set PUSH_SECRET="$(openssl rand -hex 32)"   # required — see below
supabase functions deploy push --no-verify-jwt
```

`PUSH_SECRET` is not optional. The function is deployed with `--no-verify-jwt`,
so that header is the only thing between the schedule and the open internet;
without the secret set the function refuses to run and answers `503`.

Then schedule it: Dashboard → **Edge Functions → push → Schedules** (or Database
→ Cron) → new schedule, expression `*/5 * * * *` (every 5 minutes). **The
schedule must send the header** `x-push-key: <the same value>` — a schedule
without it gets `403` and no notification is ever sent. That one schedule powers
task reminders, low-stock alerts, and the morning digest.

## 5. Host the app

Any static hosting works — the same server as the Elaks website, Netlify, Cloudflare Pages, GitHub Pages. Upload the whole folder **including Ponuda_TEMPLATE.docx**. HTTPS is required (push and PWA install don't work over http). 

## 6. Install on your phone

1. Open the URL in Chrome (Android) or Safari (iPhone).
2. Log in with the user from step 1.3.
3. **Add to Home Screen** (on iPhone this step is required before notifications can work).
4. Open the installed app → Опции → **Вклучи** push notifications.
5. Repeat on your laptop browser — every device gets its own subscription.

## 7. The widget and the alarm for Android phones (optional)

Today's tasks, jobs and guests on the home screen, and an alarm on the whole screen for what has a time. It is a small app beside Centrala, in `android/` (see its README).

1. SQL Editor → run `supabase/migrations/0016_widget.sql`.
2. GitHub → this repository → Settings → Secrets and variables → Actions → New repository secret: name `WIDGET_KEY`, value 30 or more random letters and numbers. The widget app is signed with it, so **never change it**: phones would refuse every later version. Keep a copy in your password manager.
3. GitHub → Actions → Widget app → Run workflow. It tries the app on three Android versions, signs it, and adds `centrala-widget.apk` to the repository.
4. On each phone: Centrala → Settings → Widget and alarm, and its steps.

## Daily use in one paragraph

Morning: the digest push tells you how many tasks per context. **Денес** shows overdue + today; tap the square to complete; ↻ marks recurring tasks (standup, invoicing). **Лагер**: tap an article → + Прием / − Издавање; amber LED = below minimum (you'll also get a push), red = out of stock. **Понуди**: + creates an offer — search articles to add them (specs come along automatically), per-meter items show "???" and are excluded from the total with the footnote written for you, "Рачна ставка" is for montage/labor. "Зачувај + Генерирај .docx" downloads the finished Word offer. When a client accepts, set status to Прифатена and tap "Одземи од лагер" — the pieces leave inventory with the offer number as reference.

## Before changing the app

```bash
npm install     # once
npm run check   # duplicate ids, dead handlers, no-undef over the inline script
```

CI runs the same two checks on every push. They take a few seconds and catch the
mistakes this shape of app makes silently — a renamed id that one caller missed,
a button wired to a function that no longer exists.

## If something doesn't work

- **Login fails** → check CONFIG values and that the user exists in Authentication.
- **No push on iPhone** → the app must be installed to the home screen first, iOS 16.4+.
- **Offer generation error** → Ponuda_TEMPLATE.docx must sit next to index.html on the server.
- **The alarm does not ring** → on the phone open the app Centrala widget → Whole-screen alarm: it says what the phone does not allow yet. Samsung, Xiaomi and Huawei phones also put apps to sleep; the same page says which setting stops that.
- **No digest** → check the Edge Function schedule is active and secrets are set (`supabase secrets list`). Then check the function's logs: `503 not configured` means `PUSH_SECRET` is missing, `403 forbidden` means the schedule is not sending the `x-push-key` header.
