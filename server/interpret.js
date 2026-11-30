// Builds the LLM request for "what did this person most likely mean?" and
// validates the reply. The LLM only ever suggests: the user always confirms.

const str = (v, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

const SYSTEM_PROMPT = `You are the understanding layer of "Apni Awaaz", an assistive app for an Indian speaker with atypical speech (for example dysarthria after a stroke, cerebral palsy or Parkinson's).
A speech recognizer produced an imperfect transcript of what they just said. You also get:
- their personal history: what recognizers heard in the past -> what they actually meant,
- candidates from an on-device sound matcher that compares the audio with this person's own recordings,
- their personal vocabulary (family names, places, medicines).

Infer what they most likely meant.
Rules:
- Strongly prefer sentences from their history when the match is plausible; their errors repeat.
- Reply in their language and the same script their history uses. Keep English words as spoken in mixed speech.
- Keep sentences short and natural, like the examples. Never add facts they did not say.
- If the transcript is empty or noise, rely on the sound matcher and lower your confidence.
- A transcript of one short sound ("aa", "mm", "ఆ", "हाँ" alone) or one that appears in the history of several different phrases tells you almost nothing: then follow the sound matcher's top candidate unless something else clearly points elsewhere.
- "urgent" is true only if the meaning is about pain, a fall, breathing trouble, chest pain, bleeding or asking for urgent help.
Return ONLY a JSON object:
{"best_guess": string, "alternatives": [string, string], "confidence": number between 0 and 1, "matched_phrase_id": string or null, "urgent": boolean, "note": string (max 12 English words explaining why)}`;

export function buildInterpretMessages(input) {
  const language = str(input.languageName, 40) || 'unknown';
  const transcripts = (Array.isArray(input.transcripts) ? input.transcripts : [])
    .slice(0, 4)
    .map((t) => ({ engine: str(t.engine, 30), text: str(t.text, 240) }))
    .filter((t) => t.text);
  const candidates = (Array.isArray(input.candidates) ? input.candidates : []).slice(0, 8);
  const examples = (Array.isArray(input.examples) ? input.examples : []).slice(0, 60);
  const vocabulary = (Array.isArray(input.vocabulary) ? input.vocabulary : []).map((w) => str(w, 40)).filter(Boolean).slice(0, 50);
  const recent = (Array.isArray(input.recent) ? input.recent : []).map((r) => str(r, 120)).filter(Boolean).slice(0, 5);
  const conditions = (Array.isArray(input.conditions) ? input.conditions : []).map((c) => str(c, 40)).filter(Boolean).slice(0, 6);

  const lines = [];
  lines.push(`Language: ${language}`);
  lines.push('');
  lines.push('What speech recognizers heard this time:');
  if (transcripts.length) transcripts.forEach((t) => lines.push(`- ${t.engine || 'asr'}: "${t.text}"`));
  else lines.push('- (no transcript available)');
  lines.push('');
  lines.push('On-device sound matcher (compares the audio with their own recordings), best first:');
  if (candidates.length) {
    candidates.forEach((c, i) =>
      lines.push(`${i + 1}. [${str(c.id, 60)}] ${str(c.text, 160)}${c.meaning ? ` (${str(c.meaning, 80)})` : ''} - score ${Number(c.score || 0).toFixed(2)}`)
    );
  } else lines.push('- (no recordings taught yet)');
  lines.push('');
  lines.push('Their history - heard -> meant [phrase id]:');
  if (examples.length) examples.forEach((e) => lines.push(`- "${str(e.heard, 160)}" -> "${str(e.meant, 160)}" [${str(e.id, 60)}]`));
  else lines.push('- (none yet)');
  if (vocabulary.length) lines.push('', `Personal vocabulary: ${vocabulary.join(', ')}`);
  if (recent.length) lines.push('', `Recently said: ${recent.join(' | ')}`);
  if (conditions.length) lines.push('', `Health conditions: ${conditions.join(', ')} (phrases about these are more likely)`);
  lines.push('', 'Return the JSON object now.');

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: lines.join('\n') },
  ];
}

export function knownPhraseIds(input) {
  const ids = new Set();
  const list = (v) => (Array.isArray(v) ? v : []);
  for (const c of list(input?.candidates)) if (c?.id) ids.add(String(c.id));
  for (const e of list(input?.examples)) if (e?.id) ids.add(String(e.id));
  return ids;
}

export function sanitizeInterpretation(raw, allowedIds = new Set()) {
  const best = str(raw?.best_guess, 240);
  const alternatives = [];
  for (const alt of Array.isArray(raw?.alternatives) ? raw.alternatives : []) {
    const a = str(alt, 240);
    if (a && a !== best && !alternatives.includes(a)) alternatives.push(a);
    if (alternatives.length === 3) break;
  }
  let confidence = Number(raw?.confidence);
  if (!Number.isFinite(confidence)) confidence = 0.5;
  confidence = Math.min(1, Math.max(0, confidence));
  const id = raw?.matched_phrase_id == null ? null : String(raw.matched_phrase_id);
  return {
    best_guess: best,
    alternatives,
    confidence: best ? confidence : 0,
    matched_phrase_id: id && allowedIds.has(id) ? id : null,
    urgent: raw?.urgent === true,
    note: str(raw?.note, 120),
  };
}
