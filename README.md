# n8n student-teacher matching (KoBoToolbox + Google Forms)

[![tests](https://github.com/hashirkhan21/n8n-student-teacher-matching/actions/workflows/tests.yml/badge.svg)](https://github.com/hashirkhan21/n8n-student-teacher-matching/actions/workflows/tests.yml)

An importable n8n workflow for a small tutoring programme: teachers sign up with a Google Form, students are registered in KoBoToolbox, and each new student request is matched to a teacher by **subject, level, shared language, availability and needs**. The workflow only *proposes* a match: a coordinator confirms it in the sheet. Anything that doesn't fit goes to a **Needs review** tab with a plain reason.

Demo on made-up sample data. See [What has and hasn't been tested](#what-has-and-hasnt-been-tested).

```mermaid
flowchart LR
  GF[Google Form] -->|Apps Script| WT[Webhook: teacher sign-up]
  WT --> NT[Normalize teacher] -->|valid| ST[(Teachers)]
  KB[KoBoToolbox REST Service] --> WS[Webhook: student request]
  WS --> NS[Normalize request] -->|valid| SR[(Requests)]
  SR --> RT[Read Teachers] --> RM[Read Matches] --> M[Match request]
  M -->|fits| SM[(Matches: Proposed)]
  NT -->|invalid / no consent| NR[(Needs review)]
  NS -->|invalid / no consent| NR
  M -->|no teacher fits / duplicate| NR
```

## How a match is chosen

A teacher is a candidate only if **all** of these are true:

- teaches the subject, at the student's level
- shares at least one language and one time slot (e.g. `mon_evening`)
- has a free place (only `Proposed` and `Confirmed` matches take a place)
- the lesson mode works: online fits anyone, in person needs both sides willing and the same city
- their profile isn't paused

Candidates are then ranked: 3 points per shared slot (up to 4), 4 points per student need the teacher has experience with, 1 point per free place. Ties go to the teacher with fewer students. The Matches row says why, for example:

> teaches maths at intermediate level; 2 shared slots: Mon evening, Sat morning; shared language: arabic, english; has experience with reading support; 1 of 2 places taken after this match

It also lists up to 2 alternatives. If a student's need isn't covered by the chosen teacher, the reason starts with `CHECK:` so the coordinator sees it. When nobody fits, Needs review names the closest teacher and what was missing (`no free places (1 of 1 taken)`, `different city for in-person lessons`).

The rules and points are plain settings at the top of the **Match request** node. No AI is involved: the same inputs always give the same match, and every decision can be explained to a family or a volunteer.

## Reliable

- **Duplicates:** the same family, child and subject always get the same Request ID, so a re-sent KoBoToolbox submission updates one row and is not matched twice. The same email always gets the same Teacher ID, so a teacher editing their answer updates their row.
- **Retries:** every Google Sheets step retries 3 times. The sample run makes the Requests sheet fail once on purpose; the request was still saved and matched.
- **Always answers:** both webhooks reply 200 with `{ accepted, reason }` even for rejected entries, so KoBoToolbox and Apps Script don't keep re-sending a bad entry. Wrong or missing secret → 403, nothing stored.
- **Places:** a teacher is never proposed more students than the places they offered.
- **Empty tabs:** an empty Matches tab is fine, and an empty Teachers tab sends the request to Needs review instead of failing the run.

## Safe with personal data (GDPR-minded)

These are practical measures in the workflow, not legal advice; the organisation stays the data controller and decides its lawful basis and retention.

- **Consent first:** an entry without consent is not stored at all. Needs review gets only the form's own submission id and the reason.
- **Data minimisation:** the matcher sees only subject, level, languages, slots, mode, city and needs. Names and contact details stay in the Requests and Teachers tabs; Matches and Needs review hold ids and reasons only.
- **No copies in n8n's log:** the workflow doesn't save data of successful runs (`saveDataSuccessExecution: none`). Failed runs are kept for debugging, so set execution pruning (see docs/setup.md).
- **Webhooks need a secret header**, stored as an n8n credential and in Apps Script properties, never in the workflow file. KoBoToolbox's REST Service can send custom headers.
- **Formula injection:** text starting with `=`, `+`, `-` or `@` is stored as plain text, so a form answer can't run as a Sheets formula.
- **Deletion requests:** every row carries its Request ID / Teacher ID and the KoBoToolbox submission id, so one person's data can be found and removed everywhere.

## Set it up

Short version (full steps in [docs/setup.md](docs/setup.md)):

1. n8n: **Import from file** → `workflow/student-teacher-matching.json`.
2. Create a Header Auth credential named *Matching webhook secret* (header `X-Webhook-Secret`, a long random value) and pick it on both webhooks.
3. Make a Google Sheet with tabs `Teachers`, `Requests`, `Matches`, `Needs review` (headers in docs/setup.md); paste its URL into the six Sheets nodes and pick your Google credential.
4. KoBoToolbox: Project → Settings → REST Services → add the student webhook URL with the secret as a custom header. Field names are set at the top of **Normalize student request**.
5. Google Form: add `apps-script/forward-to-n8n.gs` and an *On form submit* trigger. Question titles are set at the top of **Normalize teacher sign-up**.

## Tests

```bash
npm test                                         # 24 unit and structure tests, no n8n needed
N8N_BIN=/path/to/n8n ./scripts/run-in-n8n.sh     # end-to-end run in a throwaway self-hosted n8n
```

- `test/` runs the exact JavaScript inside each Code node against the sample teachers and students, and checks the workflow file (every node reachable, every "no" branch ends in Needs review, secret header on both webhooks, no credentials or sheet ids inside).
- `scripts/run-in-n8n.sh` imports the workflow into a real n8n with a stand-in for Google Sheets, posts 8 teacher sign-ups and 11 student requests in the KoBoToolbox and Apps Script formats, and checks where each one landed. Result: [samples/sample-run.md](samples/sample-run.md) (all 25 checks pass).

## What has and hasn't been tested

- **Tested:** the workflow imported and ran in a self-hosted **n8n 2.50.20**: header auth, both webhooks, validation, consent handling, duplicates, paused teachers, full teachers, in-person city rules, a Sheets write failing once and being retried, and formula escaping. Google Sheets was a local mock that keeps state between runs.
- **Not tested yet:** a real Google Sheet, a live KoBoToolbox project (the payload follows KoBoToolbox's REST Service JSON: group paths and space-separated multiple choice), the Apps Script running inside a real Google Form, n8n Cloud and n8n 1.x. These need the organisation's accounts and are the first thing to check on a real setup.

## Files

```
workflow/student-teacher-matching.json   import this into n8n (built from nodes/)
nodes/*.js                               the JavaScript of each Code node
apps-script/forward-to-n8n.gs            Google Form -> n8n, with retries
scripts/build-workflow.mjs               rebuilds the workflow file after editing nodes/
scripts/run-in-n8n.sh                    end-to-end run in real n8n with a mock Sheets
samples/                                 made-up teachers and students, and the sample run
docs/setup.md                            setup, sheet headers, settings, privacy checklist
```
