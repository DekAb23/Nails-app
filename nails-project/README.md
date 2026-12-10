This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Environment variables

Set these variables in `.env.local` for local development and in the deployment platform's environment settings for production:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SMS_KEY`
- `SMS_USER`
- `SMS_PASS`
- `SMS_SENDER`
- `SUPABASE_SERVICE_ROLE_KEY` – server-only key (Supabase → Settings → API → `service_role`). Used by the API routes; never expose it in client code.
- `CRON_SECRET` – random secret the external scheduler must send to `/api/reminders`, either as `Authorization: Bearer <secret>` or as `?secret=<secret>`.
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` – keys for push notifications to the manager (generate with `npx web-push generate-vapid-keys`; the subject is the site URL or a `mailto:` address). Without them, manager notifications fall back to SMS.
- `SESSION_SECRET` (optional) – signs the customer session cookie; defaults to the service role key.

Do not commit `.env.local` or share SMS provider credentials or server keys. SMS delivery requires all four `SMS_*` variables to be configured.

## Database setup

Run these once in the Supabase SQL Editor:

- `bookings_no_overlap.sql` – database constraint that prevents two active bookings from overlapping.
- `security_hardening.sql` – part 1 (verification codes table) before deploying the server-side booking flow; part 2 (locks the bookings table) only after it is live.
- `business_hours_sync.sql` – syncs the weekly `business_hours` table with the current hours. Run it **before** deploying the version that reads weekly hours from the database; afterwards the manager edits them in the admin under "זמינות" → "שעות פעילות קבועות".
- `reviews_setup.sql` – creates the `reviews` table. Customers who verified their phone by SMS and had a past confirmed treatment can post one review (1–5 stars + comment); it is published immediately and the manager can hide or delete it in the admin under "עוד" → "ביקורות לקוחות".
- `push_setup.sql` – creates the `push_subscriptions` table. The manager installs the admin to the home screen (on iPhone: Share → Add to Home Screen, iOS 16.4+), then enables notifications in the admin under "עוד" → "התראות לטלפון". New booking requests, customer cancellations and new reviews then arrive as push notifications; if no device receives one, booking/cancellation alerts are sent by SMS instead.
- `customer_flags_setup.sql` – creates the `customer_flags` table used by the customers screen: "הסרה מהרשימה" hides a customer from the list (her booking history is kept and she reappears if she books again), and "חסימה" blocks a phone number – the booking page then silently shows her no available times (and an attempt to book looks like the time was just taken). Existing bookings are not cancelled automatically.
