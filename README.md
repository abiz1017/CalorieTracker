# CalorieTracker

A lightweight personal calorie/macro dashboard with a ChatGPT-facing MCP endpoint.

## Daily Fuel (private Devin App)

Daily Fuel is a separate, static calorie and protein tracker. Run it with Node.js 22+:

```bash
npm run start:daily-fuel
node --test daily-fuel/test/*.test.mjs
```

Open `http://localhost:3100` (override with `PORT`). Deploy **this** command, not
the legacy server below. The static server has no access to the shared data
file or legacy MCP and API routes.

Meals and imports are read only by the browser and saved in its local storage.
The app has no accounts, sync, or live Notion connection. Anyone sharing the
same browser profile can see its meals. Use **Export backup** before clearing
browser data or to manually transfer meals to another device.

Import a CSV with `Date,Name,Calories,Protein`, or a JSON backup made by Daily
Fuel. The app keeps blank nutrients unknown, reports partial totals for missing
values, and marks estimates independently. Prefix an estimate with `~`, or
add an `Estimated` column with `true` to mark all populated values on that row.
An exact CSV reimport skips already recorded rows. If a new row has the same
date and meal name but different nutrition, review the warning before adding
it as a separate entry. Edit the existing entry to correct it instead.

## What it does

- Shows today's calories and protein/carbs/fat against daily targets.
- Lets the website or ChatGPT log meals into the same data store.
- Displays ChatGPT-selected restaurant/food suggestions on an interactive map.
- Displays a cook-at-home grocery list as an alternative to eating out.
- Exposes MCP tools for daily nutrition, logging meals, setting targets, food suggestions, and grocery lists.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The MCP endpoint is `http://localhost:3000/mcp`.

## MCP tools

- `get_daily_nutrition`
- `log_meal`
- `set_daily_targets`
- `replace_food_suggestions`
- `replace_grocery_list`

## Connect it to ChatGPT

Deploy the app to an HTTPS host that supports a long-running Node process (Render, Railway, Fly.io, etc.). Then enable developer mode in ChatGPT and add the deployed `/mcp` URL as a custom app/connector. Once connected, ChatGPT can invoke the tools above to update the same dashboard you view in the browser.

OpenAI's Apps SDK / MCP documentation is the source of truth for the current connection flow: https://developers.openai.com/apps-sdk/

## Persistence

The MVP uses a local `data.json` file. This is ideal for local development and a single persistent server, but production should move storage to Postgres/Supabase before deploying to an ephemeral/serverless platform.

## Suggested next production step

Replace the local JSON store with Supabase/Postgres and add per-user authentication. The MCP tool contracts and browser API can remain essentially unchanged.
