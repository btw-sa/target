# BTW Target

Monthly branch targets, the 100-point branch score and the incentive points split for By The Way.
Arabic and English, phone first, the same BTW identity and sign-in as [BTW Training](https://github.com/btw-sa/training).

**Status (28 Dec 2026): stage 1, trial copy.** The site runs fully in the browser with fictional demo
data. Next: the live server on the Supabase project shared with BTW Training, and the 05:00 daily
sales update from Foodics.

The agreed rules are in [docs/rules.md](docs/rules.md).

## How it fits together

```
 GitHub Pages: btw-sa.github.io/target          Supabase (shared with BTW Training)
 ┌─────────────────────────────┐   HTTPS   ┌─────────────────────────────────────────┐
 │ index.html + src/*.js       │ ────────▶ │ Edge Function btw-target (stage 2)      │
 │ engine.js (all the maths)   │           │  · same sign-in as training (session)   │
 │ app.js (screens)            │ ◀──────── │  · runs engine.js on the full data      │
 └─────────────────────────────┘           │ Postgres: target_* tables, audit log    │
                                           └─────────────────────────────────────────┘
 GitHub Actions, every day 05:00 Riyadh (stage 2): Foodics reports → sales tables, with a run log
```

| Path | What it is |
| --- | --- |
| `src/engine.js` | Every calculation: target, score, payout, forecast. Pure; runs in the browser and on the server. |
| `src/app.js` | Screens: overview, branch, points statement, monthly input, calendar, settings, audit log. |
| `src/i18n.js` | Every Arabic and English string. |
| `src/styles.css` | BTW identity, light and dark. |
| `scripts/build.js` | Builds `site/` for GitHub Pages; `--data FILE --one OUT` makes a private one-file preview. |
| `scripts/make-demo.js` | Writes `scripts/demo-data.js`, the fictional data of the public trial copy. |
| `test/` | Engine tests: `npm test`. |
| `docs/rules.md` | The agreed rules, in words. |

## Run it

```bash
npm test                 # engine tests
npm run build            # site/ with demo data
```

## Rules the code keeps

- No real sales, staff data, passwords or keys in this public repository (`.gitignore` blocks data files).
- Records are voided with a reason, never deleted; every change goes to the audit log.
- A locked month is a snapshot: later changes to settings or inputs do not touch it.
- Every number the management may want to change is a setting, not a constant in the code.
