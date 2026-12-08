# Pipeline Black Box

Process your transaction CSVs into a validated, deduplicated ledger. Inspect rejected rows, export clean data and test recovery from injected pipeline failures.

**[Live demo](https://pipeline-black-box.vercel.app)** · [Portfolio case study](https://palashverma.tech/projects/pipeline-black-box) · [All projects](https://palashverma.tech)

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white) ![Gemini](https://img.shields.io/badge/Gemini-API-8E75B2?logo=googlegemini&logoColor=white) ![License: MIT](https://img.shields.io/badge/License-MIT-lime.svg)

## The problem

Duplicate deliveries, unexpected schema changes and crashes between writes and acknowledgements can corrupt analytics or silently lose revenue records.

## Approach

Built a deterministic event-processing engine that ingests uploaded CSVs with explicit column mapping, exact currency arithmetic, schema contracts, a quarantine queue and an event-ID keyed ledger. Synthetic examples remain available separately. The browser exposes failures and recovery actions, while the server independently reproduces action history before Gemini explains the evidence. This portfolio edition models event-processing semantics; it does not host Kafka or Debezium.

## Features

- Upload real transaction CSVs, map columns and process up to 5,000 rows locally
- Inspect validation errors and export clean ledger and quarantined rows as CSV
- Inject duplicate deliveries without double-counting warehouse revenue
- Quarantine v2 schema events until an explicit mapping is approved
- Crash after a warehouse write but before offset acknowledgement
- Recover from the checkpoint or replay the entire source log safely
- Reconcile payments and refunds using integer monetary values
- Export complete logs and receive Gemini reports linked to computed evidence

## Tech stack

TypeScript · Next.js · Event Processing · Idempotency · Data Contracts · Gemini API

## Run it locally

Requires Node.js 24+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # add your Gemini API key
pnpm dev                     # http://localhost:3000
```

| Command | What it does |
|---|---|
| `pnpm dev` | Start the development server |
| `pnpm build` | Production build |
| `pnpm test` | Run the unit and route tests |
| `pnpm typecheck` | Type-check the project |

### Environment variables

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Required for the Gemini features. Get one at https://aistudio.google.com/apikey |
| `GEMINI_DETECTIVE_FALLBACK_MODEL` | Optional model override |
| `GEMINI_DETECTIVE_MODEL` | Optional model override |
| `GEMINI_EMBEDDING_MODEL` | Optional model override |
| `GEMINI_FALLBACK_MODEL` | Optional model override |
| `GEMINI_MODEL` | Optional model override |

The Gemini key is only read on the server; it is never sent to the browser.

## Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/neil856/pipeline-black-box&env=GEMINI_API_KEY)

## About

Built by [Palash Verma](https://palashverma.tech). It also runs inside the portfolio at [palashverma.tech/data/pipeline](https://palashverma.tech/data/pipeline).

Licensed under the [MIT License](LICENSE).
