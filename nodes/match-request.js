// Match request: picks the best teacher for one student request.
// Runs once for all items. Reads the request from "Normalize student request" (no name or contact),
// the Teachers tab from "Read Teachers" and the Matches tab from "Read Matches".
// It only proposes a match: a coordinator confirms it in the Matches tab.

// ---- Settings ----
const TAKES_A_PLACE = ['proposed', 'confirmed']; // match statuses that use one of a teacher's places
const MAX_ALTERNATIVES = 2;
const POINTS = { sharedSlot: 3, maxSharedSlots: 4, needCovered: 4, freePlace: 1 };
// ---- End of settings ----

const LABEL = {
  mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun',
};
const slotLabel = (s) => {
  const [d, p] = s.split('_');
  return `${LABEL[d] || d} ${p}`;
};
const words = (s) => s.replace(/_/g, ' ');
const list = (v) => String(v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const lowerKeys = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.trim().toLowerCase(), v]));

function hash(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function readTeacher(row) {
  const r = lowerKeys(row);
  return {
    id: String(r['teacher id'] ?? '').trim(),
    subjects: list(r.subjects),
    levels: list(r.levels),
    languages: list(r.languages),
    availability: list(r.availability),
    mode: String(r.mode ?? 'either').trim().toLowerCase(),
    city: String(r.city ?? '').trim().toLowerCase().replace(/^'/, ''),
    max: Math.max(Number.parseInt(r['max students'], 10) || 1, 1),
    support: list(r.support),
    status: String(r.status ?? 'active').trim().toLowerCase(),
  };
}

function match(request, teacherRows, matchRows) {
  const matches = matchRows.map(lowerKeys).filter((m) => m['request id']);
  const active = matches.filter((m) => TAKES_A_PLACE.includes(String(m.status ?? '').trim().toLowerCase()));

  const existing = active.find((m) => m['request id'] === request.request_id);
  if (existing) {
    return { matched: false, stage: 'duplicate', reason: `already has a ${String(existing.status).toLowerCase()} match (${existing['match id']})` };
  }

  const load = {};
  for (const m of active) load[m['teacher id']] = (load[m['teacher id']] || 0) + 1;

  const teachers = teacherRows.map(readTeacher).filter((t) => t.id);
  if (!teachers.length) return { matched: false, stage: 'no teachers', reason: 'the Teachers tab is empty' };

  const checked = teachers.map((t) => {
    const missing = [];
    const sharedSlots = t.availability.filter((s) => request.availability.includes(s));
    const sharedLanguages = t.languages.filter((l) => request.languages.includes(l));
    const used = load[t.id] || 0;
    if (t.status !== 'active') missing.push('profile paused');
    if (!t.subjects.includes(request.subject)) missing.push(`does not teach ${request.subject}`);
    if (!t.levels.includes(request.level)) missing.push(`does not teach ${request.level} level`);
    if (!sharedLanguages.length) missing.push('no shared language');
    if (!sharedSlots.length) missing.push('no shared time slot');
    if (used >= t.max) missing.push(`no free places (${used} of ${t.max} taken)`);
    // Online works anywhere. In person needs both sides willing and the same city.
    const modesClash = (request.mode === 'online' && t.mode === 'in_person') || (request.mode === 'in_person' && t.mode === 'online');
    const mustMeet = request.mode === 'in_person' || t.mode === 'in_person';
    if (modesClash) missing.push(`wants ${words(request.mode)}, teacher is ${words(t.mode)} only`);
    else if (mustMeet && (!t.city || t.city !== request.city)) missing.push('different city for in-person lessons');

    const covered = request.needs.filter((n) => t.support.includes(n));
    const uncovered = request.needs.filter((n) => !t.support.includes(n));
    const score =
      POINTS.sharedSlot * Math.min(sharedSlots.length, POINTS.maxSharedSlots) +
      POINTS.needCovered * covered.length +
      POINTS.freePlace * (t.max - used);
    return { t, missing, sharedSlots, sharedLanguages, covered, uncovered, used, score };
  });

  const fits = checked
    .filter((c) => !c.missing.length)
    .sort((a, b) => b.score - a.score || a.used - b.used || a.t.id.localeCompare(b.t.id));

  if (!fits.length) {
    const closest = [...checked].sort((a, b) => a.missing.length - b.missing.length || a.t.id.localeCompare(b.t.id))[0];
    return {
      matched: false,
      stage: 'no match',
      reason: `no teacher fits; closest is ${closest.t.id} (${closest.missing.join(', ')})`,
    };
  }

  const best = fits[0];
  const reasons = [
    `teaches ${request.subject} at ${request.level} level`,
    `${best.sharedSlots.length} shared slot${best.sharedSlots.length > 1 ? 's' : ''}: ${best.sharedSlots.map(slotLabel).join(', ')}`,
    `shared language: ${best.sharedLanguages.join(', ')}`,
  ];
  if (best.covered.length) reasons.push(`has experience with ${best.covered.map(words).join(', ')}`);
  if (best.uncovered.length) reasons.push(`CHECK: no experience listed with ${best.uncovered.map(words).join(', ')}`);
  reasons.push(`${best.used + 1} of ${best.t.max} places taken after this match`);

  return {
    matched: true,
    match_row: {
      'Proposed at': new Date().toISOString(),
      'Match ID': `M-${hash(`${request.request_id}|${best.t.id}`)}`,
      'Request ID': request.request_id,
      'Teacher ID': best.t.id,
      Subject: request.subject,
      Level: request.level,
      'Shared slots': best.sharedSlots.map(slotLabel).join(', '),
      Score: best.score,
      Reasons: reasons.join('; '),
      Alternatives: fits.slice(1, 1 + MAX_ALTERNATIVES).map((c) => `${c.t.id} (score ${c.score})`).join(', '),
      Status: 'Proposed',
    },
  };
}

const request = $('Normalize student request').first().json.request;
const teacherRows = $('Read Teachers').all().map((i) => i.json);
const matchRows = $('Read Matches').all().map((i) => i.json);
const result = match(request, teacherRows, matchRows);
if (!result.matched) {
  result.review_row = {
    'Received at': new Date().toISOString(),
    Source: 'Matcher',
    'Record ID': request.request_id,
    Stage: result.stage,
    Reason: result.reason,
  };
}
return [{ json: result }];
