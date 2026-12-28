# Tender Docket

Reads tender alerts and notices that a bidder already has, says which ones fit what they bid for, and gets the docket
ready. The bidder checks it, sets the prices, makes the declarations, signs and submits. The app does none of those.

It runs on the bidder's own computer and opens in their browser. It fetches nothing, sends nothing and has no tracking.

## Run it

Needs Java 17. Clone with `--recurse-submodules`, then `./gradlew run`.

Records go in a "Tender Docket" folder in the home folder. To keep them elsewhere: `./gradlew run --args="/other/folder"`.
Each save keeps the copy before it in "earlier".

## What it reads

PDFs with text in them, saved e-mails (`.eml`), web pages, text files, and pasted text. Scanned PDFs aren't read yet.
The labels it looks for are common wordings. They haven't been checked against a real alert from any portal.

## Where things are

- `Intake.kt` reads what comes in. `Desk.kt` is everything a person can do. `Export.kt` writes the docket folder.
- `Records.kt` and `Store.kt` keep the records. `Server.kt` serves the screens in `src/main/resources/ui`.
- The shared modules come from the `shared-libraries` submodule: `form-core`, `reading-core` and `docket-core`. It is
  pinned to the branch of a draft there (Shared-Libraries-asoc #35) until that is merged.

## This repo is public

Never commit a client's papers, tenders, alerts or records, or anything that names a client. Every company, tender and
number in the tests is made up. No licence has been chosen yet.
