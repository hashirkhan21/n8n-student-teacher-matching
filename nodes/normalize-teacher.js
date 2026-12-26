// Normalize teacher sign-up: Google Forms answer (sent by apps-script/forward-to-n8n.gs) -> one clean record.
// Runs once for all items. Body: { response_id, submitted_at, answers: { "Question title": ["answer"] } }

// ---- Settings: change the question titles to match your Google Form ----
const QUESTIONS = {
  first_name: 'First name',
  email: 'Email',
  subjects: 'Subjects you can teach', // checkboxes
  levels: 'Levels you can teach', // checkboxes
  languages: 'Languages you can teach in', // checkboxes
  availability: 'When are you free?', // checkboxes like "Monday evening"
  mode: 'Online or in person?', // multiple choice: Online | In person | Either
  city: 'City (for in-person lessons)',
  max_students: 'How many students can you take?',
  support: 'Experience with', // checkboxes, optional
  status: 'Status', // optional: "Pause my profile" stops new matches
  consent: 'Consent', // checkbox "I agree ..." must be ticked
};
const SUBJECTS = ['maths', 'english', 'arabic', 'french', 'science', 'computing'];
const LEVELS = ['beginner', 'elementary', 'intermediate', 'advanced'];
const LANGUAGES = ['arabic', 'english', 'french', 'kurdish'];
const SUPPORT = ['reading_support', 'learning_difficulty', 'exam_prep', 'confidence'];
const MODES = ['online', 'in_person', 'either'];
const DAYS = { monday: 'mon', tuesday: 'tue', wednesday: 'wed', thursday: 'thu', friday: 'fri', saturday: 'sat', sunday: 'sun' };
const PARTS = ['morning', 'afternoon', 'evening'];
const MAX_STUDENTS_LIMIT = 10;
// ---- End of settings ----

function hash(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
const sheetSafe = (v) => {
  const s = v == null ? '' : String(v);
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
};
// "In person" -> in_person, "Reading support" -> reading_support
const code = (label) => String(label).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
// "Monday evening" -> mon_evening
const slot = (label) => {
  const [day, part] = String(label).trim().toLowerCase().split(/\s+/);
  const d = DAYS[day] || (Object.values(DAYS).includes(day) ? day : null);
  return d && PARTS.includes(part) ? `${d}_${part}` : code(label);
};

function normalize(body) {
  const answers = body?.answers || {};
  const lower = Object.fromEntries(Object.entries(answers).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const text = (k) => {
    const v = lower[QUESTIONS[k].toLowerCase()];
    return String(Array.isArray(v) ? v.join(', ') : v ?? '').trim();
  };
  const list = (k, fn = code) => text(k).split(',').map((x) => x.trim()).filter(Boolean).map(fn);
  const problems = [];
  const notes = [];
  const keepKnown = (label, values, allowed) => {
    const known = [...new Set(values.filter((v) => allowed.includes(v)))];
    const unknown = values.filter((v) => !allowed.includes(v));
    if (unknown.length) notes.push(`ignored unknown ${label}: ${unknown.join(', ')}`);
    return known;
  };
  const responseId = String(body?.response_id ?? '');

  if (!text('consent')) {
    return { valid: false, record_id: responseId, reason: 'consent not given, nothing stored', stage: 'consent' };
  }

  const first_name = text('first_name');
  const email = text('email').toLowerCase();
  const subjects = keepKnown('subject', list('subjects'), SUBJECTS);
  const levels = keepKnown('level', list('levels'), LEVELS);
  const languages = keepKnown('language', list('languages'), LANGUAGES);
  const availability = keepKnown('time slot', list('availability', slot), Object.values(DAYS).flatMap((d) => PARTS.map((p) => `${d}_${p}`)));
  const mode = code(text('mode') || 'either');
  const city = text('city');
  const support = keepKnown('experience', list('support'), SUPPORT);
  const maxRaw = Number.parseInt(text('max_students'), 10);
  const max_students = Number.isFinite(maxRaw) ? Math.min(Math.max(maxRaw, 1), MAX_STUDENTS_LIMIT) : 1;
  const status = /pause/i.test(text('status')) ? 'paused' : 'active';

  if (!first_name) problems.push('first name missing');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('email missing or invalid');
  if (!subjects.length) problems.push('no known subject');
  if (!levels.length) problems.push('no known level');
  if (!languages.length) problems.push('no known language');
  if (!availability.length) problems.push('no available time slot');
  if (!MODES.includes(mode)) problems.push(`unknown mode "${mode}"`);
  if (mode === 'in_person' && !city) problems.push('city missing for in-person lessons');

  // Same email -> same teacher id, so editing the form answer updates the same row.
  const teacher_id = email ? `T-${hash(email)}` : responseId;
  if (problems.length) return { valid: false, record_id: teacher_id, reason: problems.join('; '), stage: 'validation' };

  const teacher_row = {
    'Teacher ID': teacher_id,
    'Updated at': new Date().toISOString(),
    'First name': sheetSafe(first_name),
    Email: sheetSafe(email),
    Subjects: subjects.join(', '),
    Levels: levels.join(', '),
    Languages: languages.join(', '),
    Availability: availability.join(', '),
    Mode: mode,
    City: sheetSafe(city),
    'Max students': max_students,
    Support: support.join(', '),
    Status: status,
    Notes: notes.join('; '),
  };
  return { valid: true, record_id: teacher_id, reason: notes.join('; '), teacher_row };
}

return $input.all().map((item) => {
  const body = item.json.body ?? item.json;
  const result = normalize(body);
  const received_at = new Date().toISOString();
  if (!result.valid) {
    result.review_row = {
      'Received at': received_at,
      Source: 'Google Forms (teacher)',
      'Record ID': result.record_id,
      Stage: result.stage,
      Reason: result.reason,
    };
  }
  return { json: { received_at, source: 'google_forms', ...result } };
});
