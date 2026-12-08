# Landed

**Your first thirty days in Taiwan, as one checklist that knows your dates.**

Final project for *AI-Assisted Digital Product Development*, Fu Jen Catholic
University. Candela Varón · F15381051.

Arriving is hard for three reasons: the information is scattered across
immigration, the university and the bank; it goes out of date; and one of the
deadlines is the law — the ARC has to be filed within fifteen days of entry.

Landed answers five questions and gives you only the steps that apply to you,
each with a real date counted from the day you land. The international office
owns the content in two languages. Senior students add the tricks. Every step
shows the day it was last checked.

## What it does

* **Five questions, not forty steps.** Arrival date, visa, degree or exchange,
  scholarship or self-funded, dorm or rented flat. Dropdowns only, because the
  rules can match clean values and nothing else.
* **Deadlines as offsets.** The database stores “15 days after entry”, never a
  fixed date. Your date is worked out from the day you landed.
* **Steps that stay locked.** The bank asks for your ARC, so the bank step
  cannot be ticked until the ARC is done — and the page says why, which saves a
  wasted trip. The rule lives in the database: calling the function directly
  without the ARC is refused.
* **Two languages in one record.** You cannot publish a step with one side
  empty, which is how the Chinese version stops going stale.
* **Every change kept.** A trigger writes who changed what, with the old value
  and the new one. Nobody can edit that from the screen.

## Four roles

| Role | How you get it | What it allows |
|---|---|---|
| Visitor | not signed in | read every published step, in both languages |
| Student | any new account | the five questions, a dated checklist, ticking steps off — private to them |
| Senior student | granted by the office | all of the above, plus writing tips that the office must approve |
| Office | staff account | own the content, approve tips, grant roles, see the cohort as counts |

A student cannot read another student's checklist. That is a row level
security policy on the table, not a hidden button.

## Only Fu Jen?

No. Ten of the fifteen steps are Taiwanese law or nationwide practice and are
identical for an international student at any university in the country. Only
five belong to Fu Jen. A second campus reuses the national layer and writes
five steps of its own. One campus first, so the hard two thirds are verified
properly once.

## The files

```
index.html     the student and senior-student app
office.html    the back office for the international office
db.js          the only file that talks to Supabase
app.js         the student flow
office.js      the back-office flow
landed.css     the design system
supabase/schema.sql   tables, row level security, and the two functions that hold the rules
scripts/build-config.sh   writes the Supabase config from the environment variables
```

## Running it

Locally, any static server will do:

```sh
python3 -m http.server 8000
```

On Vercel: import this repository, leave the root directory alone, and add two
environment variables of type **Config** (not Secret — the `VITE_` prefix makes
them public, and the anon key is public by design; row level security is what
protects the data):

* `VITE_SUPABASE_URL`
* `VITE_SUPABASE_ANON_KEY`

The schema lives in [`supabase/schema.sql`](supabase/schema.sql). Run it once in
the Supabase SQL editor, then make yourself staff:

```sql
update public.landed_profiles set role = 'staff' where email = 'you@example.com';
```

## Demo accounts

Published on the sign-in box, for the class demo only. Password
`landed-demo-2026`.

| Account | Role |
|---|---|
| `landed.student@demo.fju.edu.tw` | student |
| `landed.senior@demo.fju.edu.tw` | senior student |
| `landed.office@demo.fju.edu.tw` | office |

Delete them before any real student uses this: the password is in public.

## Status

Working: the whole student loop, the three roles, and the back office with
bilingual content, tips, roles, cohort counts and the audit log.

Next: talk to five students who arrived this semester and to the office, finish
the forty steps in both languages, add reminders before a legal deadline, and
test in February with students who are really arriving.
