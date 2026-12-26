# Sample run in a real self-hosted n8n

Produced by `scripts/run-in-n8n.sh` on 2026-12-26 with n8n 2.50.20 (self-hosted, Node 24).
Google Sheets was replaced by `scripts/mock-server.mjs`, which keeps each tab in memory, so later requests see the teachers and matches written earlier. The webhook secret check was real: every post sent the header, and a post with the wrong secret was refused with 403.

All names, emails and submissions are made up (`samples/teachers.json`, `samples/students.json`).

### Teacher sign-ups (Google Forms)

| Result | Case | Reply | Tab | Details |
|---|---|---|---|---|
| PASS | Lina: maths and science, online, reading and learning support | 200 accepted=true | Teachers | T-240ba52d: maths, science; mon_evening, sat_morning; active |
| PASS | Omar: maths, online or in person in Beirut, exam prep | 200 accepted=true | Teachers | T-4c14af4c: maths; tue_evening, sat_morning, sat_afternoon; active |
| PASS | Claire: English and French, online, one place only | 200 accepted=true | Teachers | T-011048bf: english, french; mon_evening, thu_evening; active |
| PASS | Yusuf: Arabic and English, in person in Amman only | 200 accepted=true | Teachers | T-9c45047d: arabic, english; wed_evening, sun_afternoon; active |
| PASS | Sami: maths, but has paused his profile | 200 accepted=true | Teachers | T-71610719: maths; wed_evening; paused |
| PASS | Lina edits her answer (adds Wednesday evening): same row is updated | 200 accepted=true | Teachers | T-240ba52d: maths, science; mon_evening, wed_evening, sat_morning; active |
| PASS | Teacher with no email | 200 accepted=false | Needs review | validation: email missing or invalid |
| PASS | Teacher who did not tick consent: nothing stored | 200 accepted=false | Needs review | consent: consent not given, nothing stored |

### Student requests (KoBoToolbox)

| Result | Case | Reply | Tab | Details |
|---|---|---|---|---|
| PASS | Maths, intermediate, online, needs reading support | 200 accepted=true | Matches | Lina (T-240ba52d), score 12: teaches maths at intermediate level; 2 shared slots: Mon evening, Sat morning; shared language: arabic, english; has experience with reading support; 1 of 2 places taken after this match |
| PASS | Maths, advanced, in person in Beirut, exam prep | 200 accepted=true | Matches | Omar (T-4c14af4c), score 10: teaches maths at advanced level; 1 shared slot: Sat afternoon; shared language: french; has experience with exam prep; 1 of 3 places taken after this match |
| PASS | English, beginner, online (Requests sheet fails once, retried) | 200 accepted=true | Matches | Claire (T-011048bf), score 8: teaches english at beginner level; 1 shared slot: Thu evening; shared language: english; has experience with confidence; 1 of 1 places taken after this match (first Requests write got a 500 and was retried) |
| PASS | French, beginner: only fitting teacher is full | 200 accepted=true | Needs review | no match: no teacher fits; closest is T-011048bf (no free places (1 of 1 taken)) |
| PASS | Arabic, elementary, in person in Amman | 200 accepted=true | Matches | Yusuf (T-9c45047d), score 9: teaches arabic at elementary level; 1 shared slot: Sun afternoon; shared language: kurdish; has experience with reading support; 1 of 2 places taken after this match |
| PASS | Arabic, elementary, in person in Irbid: wrong city | 200 accepted=true | Needs review | no match: no teacher fits; closest is T-9c45047d (different city for in-person lessons) |
| PASS | No consent given: nothing stored | 200 accepted=false | Needs review | consent: consent not given, nothing stored |
| PASS | Unknown subject and no level | 200 accepted=false | Needs review | validation: unknown subject "history"; level missing |
| PASS | Same family sends the first request again | 200 accepted=true | Needs review | duplicate: already has a proposed match (M-68738527) |
| PASS | Maths, elementary, Wednesday evening, learning difficulty (paused teacher skipped) | 200 accepted=true | Matches | Lina (T-240ba52d), score 8: teaches maths at elementary level; 1 shared slot: Wed evening; shared language: arabic; has experience with learning difficulty; 2 of 2 places taken after this match |
| PASS | Name typed as a spreadsheet formula, no teacher left | 200 accepted=true | Needs review | no match: no teacher fits; closest is T-240ba52d (no free places (2 of 2 taken)) (name stored as text, not a formula) |

### Checks across the run

| Result | Check |
|---|---|
| PASS | Lina's edited answer updated her row (rows for Lina: 1) |
| PASS | No-consent teacher and student left no personal data in any tab |
| PASS | No teacher was given more students than their places |
| PASS | Paused teacher (Sami) got no match |
| PASS | Matches tab holds ids and reasons only, no names or contacts |
| PASS | Wrong secret refused (403) and stored nothing (Needs review rows: 8, expected 8) |

Rows at the end: Teachers 5, Requests 8, Matches 5, Needs review 8

All checks passed
