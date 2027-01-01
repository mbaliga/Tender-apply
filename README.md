# Tender Docket

**Beta:** https://mbaliga.github.io/tender-apply/

Finds tenders for a small company, runs each bid as a process, and prepares its docket. It works in a browser and can be installed from one on Windows, Mac, Linux, Android and iPhone. A thin shell around the same app adds what a browser can't do.

> This repository is public. No client's papers, tenders, alerts, keys or records belong in it. Every example here is made up.

## Try it

You need [Node 22](https://nodejs.org) or later.

```
git clone --recurse-submodules https://github.com/mbaliga/tender-apply
cd tender-apply
npm ci
npm start
```

Open http://localhost:8420 and choose **Try it with practice tenders**. Practice is made up, lives in the page's memory, and never touches real records.

Every CI run also keeps the built browser version, and installers for Windows, Mac, Linux and Android, under its artifacts. The installers aren't signed yet, so each system warns before it opens one.

## How it works

1. **Find.** It asks tender providers with the client's own account and key, or reads alert emails, PDFs, photos and pasted text. A rule says what the company bids for.
2. **Read and assess.** It reads the tender document on the device, scans included, and lists what the tender asks for. Each finding carries its page and its words. It compares them with the company file and past bids.
3. **Decide.** A person says bid or pass, and why.
4. **Prepare, check, pack.** It keeps the checklist, fills Word and PDF forms from the company file, and stops the bid where something is missing, unchecked or about to expire.
5. **Hand over.** The person sets prices, signs, declares and submits on the portal. The app never does.
6. **Result and learn.** It counts what was decided, why, and how it ended, and suggests changes to the rules. Nobody's rule changes until they accept it, and each change can be taken back. No model is trained.

The process is a definition that the [loop engine](https://github.com/mbaliga/Shared-Libraries-asoc) in Shared-Libraries-asoc runs. It exports as BPMN 2.0.

## What works where

| | Browser, or installed from it | Installed app (the shell) |
|---|---|---|
| Everything above, offline once opened | Yes | Yes |
| Real World Bank tenders for India, listed daily | Yes | Yes |
| TendersAPI and TenderPulse, with the client's key | No. On 30 December 2026 neither let a web page ask | Yes |
| Docket saved as | A folder in Chrome and Edge on a computer, a zip elsewhere | A folder on a computer, a zip on Android |
| AI | Claude, with an Anthropic key | Also Claude through Amazon Bedrock or Microsoft Foundry |
| iPhone and iPad | Yes | Not built. It needs an Apple developer account |

## Keys and records

Records, papers and keys stay on the device, in the browser's own storage. There is no server. A key goes only to the provider it belongs to, and no backup, docket, message or log holds one. A browser can clear what a site stores, so save a backup now and then, under Connections.

AI is off until somebody adds a key and switches it on. It has a monthly limit in dollars. It is asked only what the reading left open, sees only the pages that could answer, and an answer without a true quote from its page is dropped. A question that a model declines may go to another Claude model. Claude Opus 5.6 needs an account that allows 30 days of data retention.

## What hasn't been tried

- A real key with any paid provider. TendersAPI and TendersOnTime are written from their own documents. TenderPulse was tried with the samples it gives without a key.
- A real portal alert, a real company's papers, or a bid that was really submitted. Two of the World Bank's own bidding documents were opened and filled with a made-up company.
- A real AI answer. The tests use made-up ones.
- A phone in the hand. The tests use browser engines at phone size.

## The live app and its tenders

`.github/workflows/live.yml` builds the app, gets the day's open tenders and puts both on the `gh-pages` branch. GitHub runs its daily schedule only once that file is on `main`.

The tenders come from the World Bank's open dataset [Procurement Notice](https://financesone.worldbank.org/procurement-notice/DS00979), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit: The World Bank: Procurement Notice: World Bank Group. `scripts/tenders.mjs` keeps the open notices for India and reads places from their titles. The World Bank does not endorse this app. GeM and the central portal publish no open list that we know of, so their tenders need a provider's key or an alert.

## Work on it

`npm test` runs the logic. `npm run build -- --single` also writes `dist/practice.html`, which is practice alone in one file. `node test/browsers.mjs` walks a bid through Chrome's, Firefox's and Safari's engines. The shell is in `shell/`: `npm ci`, then `npx tauri build`.

No licence has been chosen, so the code is all rights reserved for now.
