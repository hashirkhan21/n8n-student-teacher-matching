# Setup

## 1. Import the workflow

In n8n: **Workflows → Import from file** → `workflow/student-teacher-matching.json`. Self-hosted n8n 2.x was used for testing; n8n Cloud should work the same but hasn't been tried.

## 2. Webhook secret

**Credentials → New → Header Auth**, name it `Matching webhook secret`:

- Name: `X-Webhook-Secret`
- Value: a long random string (for example the output of `openssl rand -hex 24`)

Open both webhook nodes and pick this credential. Requests without the header get 403 and nothing runs.

## 3. Google Sheet

One spreadsheet, four tabs, headers in row 1 exactly as below:

| Tab | Headers |
|---|---|
| Teachers | Teacher ID, Updated at, First name, Email, Subjects, Levels, Languages, Availability, Mode, City, Max students, Support, Status, Notes |
| Requests | Request ID, Updated at, First name, Contact, Subject, Level, Languages, Availability, Mode, City, Needs, KoBo submission, Notes |
| Matches | Proposed at, Match ID, Request ID, Teacher ID, Subject, Level, Shared slots, Score, Reasons, Alternatives, Status |
| Needs review | Received at, Source, Record ID, Stage, Reason |

Paste the Sheet URL into the six Google Sheets nodes and choose your Google Sheets credential.

**Coordinator's job:** in Matches, change `Status` from `Proposed` to `Confirmed` once both sides agree, or to `Cancelled` to free the teacher's place. Only `Proposed` and `Confirmed` count against a teacher's places. Share the sheet only with the people who need it.

## 4. KoBoToolbox (students)

Form fields (inside groups is fine; the group part of the name is ignored):

| Field | Type | Values |
|---|---|---|
| first_name | text | |
| contact | text | phone or email of the family |
| subject | select_one | maths, english, arabic, french, science, computing |
| level | select_one | beginner, elementary, intermediate, advanced |
| languages | select_multiple | arabic, english, french, kurdish |
| availability | select_multiple | mon_morning … sun_evening |
| mode | select_one | online, in_person, either |
| city | text | needed for in_person |
| needs | select_multiple | reading_support, learning_difficulty, exam_prep, confidence |
| consent | select_one | yes, no |

Different names or values? Change the settings at the top of **Normalize student request** (and the lists in **Normalize teacher sign-up** so both sides use the same codes).

Then: Project → **Settings → REST Services → Register a new service**: endpoint `https://YOUR-N8N/webhook/student-request`, type JSON, and under custom HTTP headers add `X-Webhook-Secret` with your secret. KoBoToolbox lets you send only selected fields; sending only the fields above keeps extra personal data out of n8n.

## 5. Google Form (teachers)

Question titles the workflow expects (change them at the top of **Normalize teacher sign-up**):

`First name`, `Email`, `Subjects you can teach` (checkboxes), `Levels you can teach` (checkboxes), `Languages you can teach in` (checkboxes), `When are you free?` (checkboxes like *Monday evening*), `Online or in person?` (Online / In person / Either), `City (for in-person lessons)`, `How many students can you take?`, `Experience with` (checkboxes: Reading support, Learning difficulty, Exam prep, Confidence), `Status` (optional: *Pause my profile*), `Consent` (checkbox).

Add `apps-script/forward-to-n8n.gs` to the form (instructions at the top of the file). The secret goes in Script properties, not in the code.

## 6. Privacy checklist

- Pick EU hosting where you can: self-hosted n8n in the EU or n8n Cloud's EU region, KoBoToolbox's EU server, and a Google account under your organisation's data processing terms.
- n8n **Settings → executions:** keep `Save successful executions` off (the workflow sets this) and set pruning, for example `EXECUTIONS_DATA_PRUNE=true`, `EXECUTIONS_DATA_MAX_AGE=168` (7 days) for failed runs.
- Deleting one person: search the Request ID or Teacher ID across all four tabs, and delete the KoBoToolbox submission by the id in `KoBo submission`.
- Write down your retention period (for example: delete Requests and Matches rows 12 months after the lessons end) and who can open the sheet.

## Changing the rules

Top of **Match request**:

- `TAKES_A_PLACE`: which match statuses use a teacher's place
- `MAX_ALTERNATIVES`: how many runner-up teachers to list
- `POINTS`: weight of shared slots, covered needs and free places

After editing a file in `nodes/`, run `node scripts/build-workflow.mjs` to rebuild the workflow JSON, then `npm test`.
