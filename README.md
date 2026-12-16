# SwiftRoute QuickQuote

Turns a messy customer message into a delivery quote in seconds.

**Live demo: https://swiftroute-quickquote.vercel.app** (no login needed)

> "2 cartns + washer frm shj to dxb tmrw pls" → Sharjah to Dubai, tomorrow, 2 boxes and 1 washing machine, truck, **AED 200**

SwiftRoute is a fictional delivery company in Dubai, Abu Dhabi and Sharjah. **All customers, messages, prices, bookings and phone numbers here are synthetic.**

## The problem

Customers ask for prices in free text. Staff work out each one by hand and reply hours later. If a detail is missing, the back and forth takes longer still.

## How it works

1. **Read.** The whole conversation is turned into fields: route, date, time, items, fragile.
2. **Price.** Fixed tables produce an itemised price, pick the vehicle and check for fully booked slots.
3. **Approve.** Staff correct any field, approve, then copy the reply or open it in WhatsApp through a free click-to-chat link.

If the route, date or items are missing, staff get one short booking template to send instead of a price. Places outside the three cities get a polite reply and no quote.

## When the internet is down

| | Who reads the message | Badge |
|---|---|---|
| AI available | Gemini, then Groq if Gemini fails or is slow, through `/api/parse` | AI parsed |
| No internet, no API key, both AIs busy, or no answer within 5 seconds | Keyword rules in the browser | Offline estimate |

The rules also double-check every AI answer. Both return the same fields, and the same code prices them. If the AI answers a little after 5 seconds, the quote updates itself, unless staff have already edited or approved it. The AI never sets a price. The "Simulate internet outage" switch shows the fallback.

The five sample conversations use real AI results saved in `public/js/samples.json`, so browsing the inbox makes no live calls. "Try your own message" and "Add customer reply" are read live.

The page must already be open when the connection drops. Loading it for the first time needs internet.

## Run it

Needs Node 20 or newer. There is nothing to install.

```
npm start     # http://localhost:3000
npm test
```

To use the AI parser locally, copy `.env.example` to `.env`, add a free Gemini key (aistudio.google.com), a free Groq key (console.groq.com) or both, and run `node --env-file=.env scripts/dev.js`. On Vercel, set `GEMINI_API_KEY` and `GROQ_API_KEY` as environment variables and redeploy.

Keys are only ever read on the server. Use made-up messages only: free AI plans may keep what you send.

## Code

- `public/js/data.js`: prices, bookings and sample conversations
- `public/js/parser.js`: the rule-based parser, and the check that both parsers' output goes through
- `public/js/pricing.js`: price, vehicle, availability and reply text
- `public/js/app.js`: the interface
- `api/parse.js`: the optional AI parser
- `scripts/save-samples.js`: refreshes the saved AI results

See [NOTES.md](NOTES.md) for decisions, mistakes and next steps.
