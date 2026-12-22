# VanaDrishti hackathon plan

**Pitch:** forest staff get too many satellite alerts. VanaDrishti says which ones to act on, tells the ranger, and
records what they found.

**Headline number (2025 season, real model output):** 154 satellite fire alerts collapse to about 71 places
(within 1 km and 1 day), and the model flags 35 of the 154 as likely false. Re-check in the app after step 1.

## Your research, turned into steps

| # | Step | From the research | Who | State |
|---|------|-------------------|-----|-------|
| 1 | Real data on the live site: fire history, stress, clearing, hand-check images | Phase 1: show real events | Claude, after Gautham says what may be public | Water done |
| 2 | Telegram alert to the ranger for new fires | Alert, assign, verify, close loop | Claude (code), Gautham (bot) | Code done |
| 3 | Fire replay button | Demo of the whole loop | Antigravity (prompt A) | To do |
| 4 | Headline number on the first screen | "Reduce noise from existing detectors" | Antigravity (prompt B) | To do |
| 5 | Phone check in Tamil or Kannada, offline | Field app | Gautham, on a real phone | To rehearse |
| 6 | Set a non-default demo password | Governance | Gautham | To do |
| 7 | Full rehearsal on the live site, twice | | Team | To do |

Out of scope: new detectors, conflict risk map, invasives, carbon, landslides, camera traps.

## Demo script (3 minutes)
1. Headline number (20 s).
2. Replay a past fire day: alerts appear, each with confidence and three reasons (60 s).
3. The Telegram message arrives on the ranger's phone (20 s).
4. Ranger files a verdict in flight mode, reconnects, the officer sees it (60 s).
5. Water page: which cells dry first, and the tanker list (20 s).

## Turning on the Telegram alert
1. In Telegram, message @BotFather, send `/newbot`, keep the token private.
2. Send your new bot any message, then get your chat id from `https://api.telegram.org/bot<token>/getUpdates`.
3. In Vercel, Settings, Environment Variables: add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, then redeploy.

Only new events from the live feed send a message. In the dry season's quiet weeks there may be none, so for the
demo send a test message from BotFather's chat or show a saved screenshot, and say which it is.

## Antigravity prompts

### A. Fire replay
> In `frontend/`, add a "Replay a past fire day" button to the Map page. It calls the existing
> `GET /api/alerts/verified?from=2025-01-01&to=2025-05-31`, picks the date with the most alerts, and shows that
> day's alerts on the map one by one (one per second) with p_fire, label and top_reasons. Keep a visible banner
> "Replay of <date>, not live" the whole time, and a Stop button. Read only: create no events. Do not change the
> backend. Run `npx tsc --noEmit` and `npm run build`.

### B. Headline card
> In `frontend/`, add a card at the top of the Dashboard using the same endpoint for 2025: total satellite alerts,
> how many the model labels likely_false, and the sentence "<total> alerts, <likely_false> likely false". If the
> app is showing demo data, label the card "Demo data". Do not change the backend. Run `npx tsc --noEmit` and
> `npm run build`.
