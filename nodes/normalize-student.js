// Normalize student request: KoBoToolbox REST Service submission -> one clean record.
// Runs once for all items. Each item is what the Webhook node received from KoBoToolbox.

// ---- Settings: change these to match your KoBoToolbox form ----
// Field names as they appear in the form (group prefixes like "group_x/" are ignored).
const FIELDS = {
  first_name: 'first_name',
  contact: 'contact', // phone or email: kept only in the Requests tab, never sent to the matcher
  subject: 'subject', // select_one
  level: 'level', // select_one
  languages: 'languages', // select_multiple
  availability: 'availability', // select_multiple, values like mon_evening
  mode: 'mode', // select_one: online | in_person | either
  city: 'city', // needed for in_person
  needs: 'needs', // select_multiple, optional
  consent: 'consent', // select_one: yes | no
};
const SUBJECTS = ['maths', 'english', 'arabic', 'french', 'science', 'computing'];
const LEVELS = ['beginner', 'elementary', 'intermediate', 'advanced'];
const LANGUAGES = ['arabic', 'english', 'french', 'kurdish'];
const NEEDS = ['reading_support', 'learning_difficulty', 'exam_prep', 'confidence'];
const MODES = ['online', 'in_person', 'either'];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const PARTS = ['morning', 'afternoon', 'evening'];
const SLOTS = DAYS.flatMap((d) => PARTS.map((p) => `${d}_${p}`));
// ---- End of settings ----

// Short stable hash (FNV-1a), so a repeat submission from the same family updates
// the same request instead of creating a second one. No crypto module needed.
function hash(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// Google Sheets runs text that starts with = + - @ as a formula. Store it as text instead.
const sheetSafe = (v) => {
  const s = v == null ? '' : String(v);
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
};

// KoBoToolbox sends group/field paths and select_multiple as "a b c".
function flatten(body) {
  const out = {};
  for (const [key, value] of Object.entries(body || {})) {
    if (key.startsWith('_') || key.startsWith('formhub') || key.startsWith('meta')) continue;
    const name = key.split('/').pop().toLowerCase();
    out[name] = value;
  }
  return out;
}
const one = (v) => (v == null ? '' : String(Array.isArray(v) ? v[0] ?? '' : v).trim().toLowerCase());
const many = (v) =>
  (Array.isArray(v) ? v : String(v ?? '').split(/[\s,]+/))
    .map((x) => String(x).trim().toLowerCase())
    .filter(Boolean);

function normalize(body) {
  const f = flatten(body);
  const get = (k) => f[FIELDS[k].toLowerCase()];
  const problems = [];
  const notes = [];
  const koboId = body?._id ?? body?._uuid ?? '';

  const keepKnown = (label, values, allowed) => {
    const known = [...new Set(values.filter((v) => allowed.includes(v)))];
    const unknown = values.filter((v) => !allowed.includes(v));
    if (unknown.length) notes.push(`ignored unknown ${label}: ${unknown.join(', ')}`);
    return known;
  };

  const consent = one(get('consent'));
  if (consent !== 'yes') {
    // Without consent nothing personal is kept: only the KoBo id and the reason.
    return { valid: false, record_id: String(koboId), reason: 'consent not given, nothing stored', stage: 'consent' };
  }

  const first_name = String(get('first_name') ?? '').trim();
  const contact = String(get('contact') ?? '').trim();
  const subject = one(get('subject'));
  const level = one(get('level'));
  const languages = keepKnown('language', many(get('languages')), LANGUAGES);
  const availability = keepKnown('time slot', many(get('availability')), SLOTS);
  const mode = one(get('mode')) || 'either';
  const city = String(get('city') ?? '').trim();
  const needs = keepKnown('need', many(get('needs')), NEEDS);

  if (!first_name) problems.push('first name missing');
  if (!contact) problems.push('contact missing');
  if (!SUBJECTS.includes(subject)) problems.push(subject ? `unknown subject "${subject}"` : 'subject missing');
  if (!LEVELS.includes(level)) problems.push(level ? `unknown level "${level}"` : 'level missing');
  if (!languages.length) problems.push('no known language');
  if (!availability.length) problems.push('no available time slot');
  if (!MODES.includes(mode)) problems.push(`unknown mode "${mode}"`);
  if (mode === 'in_person' && !city) problems.push('city missing for in-person lessons');

  // Same family, same child, same subject -> same request id, so resubmissions update one row.
  const request_id = `R-${hash(`${contact.toLowerCase()}|${first_name.toLowerCase()}|${subject}`)}`;
  if (problems.length) {
    return { valid: false, record_id: koboId ? String(koboId) : request_id, reason: problems.join('; '), stage: 'validation' };
  }

  // What the matcher sees: no name, no contact.
  const request = { request_id, subject, level, languages, availability, mode, city: city.toLowerCase(), needs };
  const request_row = {
    'Request ID': request_id,
    'Updated at': new Date().toISOString(),
    'First name': sheetSafe(first_name),
    Contact: sheetSafe(contact),
    Subject: subject,
    Level: level,
    Languages: languages.join(', '),
    Availability: availability.join(', '),
    Mode: mode,
    City: sheetSafe(city),
    Needs: needs.join(', '),
    'KoBo submission': String(koboId),
    Notes: notes.join('; '),
  };
  return { valid: true, record_id: request_id, reason: notes.join('; '), request, request_row };
}

return $input.all().map((item) => {
  const body = item.json.body ?? item.json;
  const result = normalize(body);
  const received_at = new Date().toISOString();
  if (!result.valid) {
    result.review_row = {
      'Received at': received_at,
      Source: 'KoBoToolbox (student)',
      'Record ID': result.record_id,
      Stage: result.stage,
      Reason: result.reason,
    };
  }
  return { json: { received_at, source: 'kobo', ...result } };
});
