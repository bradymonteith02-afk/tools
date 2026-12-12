# Tools

Personal HTML tools, served by GitHub Pages from the `main` branch.

| Page | Tool | Sync key |
| --- | --- | --- |
| `index.html` | Home page linking to each tool | — |
| `grocery.html` | Costco / Albertsons checklist | `grocery` |
| `budget.html` | Trailhead budget tracker | `trailhead-budget-state` |
| `training.html` | Positive Vibrations training tracker | `pv27-tracker` |

`sync.js` saves each tool's data in the browser and, once `SUPABASE_URL` and
`SUPABASE_KEY` are filled in and you're signed in, syncs it through the `kv`
table in Supabase (`supabase.sql` creates it). Newest change wins.

To add a tool: drop the page in, load `supabase-js` and `sync.js` in its `<head>`,
save with `Sync.save(key, data)`, read with `Sync.load(key)`, react to other
devices with `Sync.subscribe(key, fn)`, and link it from `index.html`.

To publish: commit and push to `main`. Pages rebuilds in about a minute.
