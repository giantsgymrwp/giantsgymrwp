# Giants Gym App

Gym management + member fitness plans app for Giants Gym (built multi-gym ready).

- `supabase/001_initial_schema.sql` – database tables, access rules, starter exercises
- `supabase/002_make_me_owner.sql` – links the owner login to Giants Gym
- `assets/giants-gym-logo.jpg` – logo

## App files
- `index.html` – login page
- `app.html` + `js/dashboard.js` – app shell and dashboard (role-based)
- `js/config.js` – Supabase URL + publishable key
- `css/style.css` – Giants Gym black/yellow theme

No build step: plain HTML/JS. Host free on Vercel or Netlify (framework: "Other", no build command, output folder: root).

## Phase 2: Ladies / Gents sections, staff logins, registration
1. Supabase → SQL Editor → run `supabase/003_sections_and_registration.sql`.
2. Supabase → Edge Functions → Deploy a new function → Via Editor → name it `gym-staff-admin`,
   paste `supabase/functions/gym-staff-admin/index.ts`, Deploy.
3. In the app (owner): Plans & Fees → add plans and the admission fee; Staff → add the gents and
   ladies receptionist logins; Settings → set each section's hours and the approval switch.

## Manager role
Run `supabase/004_service_access.sql` (if not yet) and `supabase/005_manager_role.sql` in the SQL Editor,
then redeploy the `gym-staff-admin` Edge Function with the latest `supabase/functions/gym-staff-admin/index.ts`.

## Staff management (roster, attendance QR, leave, pay)
Run `supabase/006_staff_management.sql` in the SQL Editor. Then Staff → Attendance QR → print and put it up at the front desk.

## WhatsApp
Run `supabase/007_whatsapp.sql` in the SQL Editor (keeps a log of messages sent).

## Scanning paper receipts / membership forms
Run `supabase/009_paper_forms.sql` (creates the private `paper-forms` photo storage and the review list).
Members → Scan paper form. Text is read in the browser (Tesseract, free); unclear fields are flagged,
and staff can send a form to the administrator to check.

## Test version
- Branch `test` -> test site (separate Vercel project, production branch = `test`) + separate TEST Supabase project.
- `js/config.js`: only `giantsgymrwp.vercel.app` uses the live database; every other address uses `TEST_DB`.
- Build the test database: run `supabase/test/loader.sql` in the TEST project's SQL Editor (it downloads `supabase/test/setup.sql`; stops on a project that already has a gym).
- After adding a numbered SQL file: `python3 tools/build_test_setup.py`.
- Release: push to `test`, check it on the test site, then merge `test` into `main` and run the new SQL on the live project.

## Members app in Urdu

`js/ur.js` holds the Urdu line for each English text in the members app, and `css/ur.css` the right-to-left layout. When you add or change a text in the members app, add or change its line there; a text without a line stays in English. Put `data-en` on anything a person typed, so it is never translated.
