# Reddit Intent Radar (MVP)

Rank Reddit posts by **buyer intent + pain severity** so indie founders can find real customer conversations quickly.

## Why this was built

Market intelligence signal (2026-02-20):
- **"How do you avoid missing high intent Reddit posts in niche subreddits?"** (r/SaaS)
- Ongoing founder pain around spending on SaaS with zero revenue and struggling to find first customers.

## What it does

- Search multiple subreddits via Reddit's public JSON endpoints (no paid API)
- Score each post by:
  - buying language
  - pain terms
  - urgency
  - evidence of failed DIY attempts
  - keyword match density
  - engagement + recency
- Return ranked opportunities with suggested outreach openers

## Run

```bash
npm start
# open http://localhost:3030
```

## Scope

Built to be useful in <3h:
- Single-screen landing + workflow
- Real live data from Reddit
- Actionable ranking + outreach aid
