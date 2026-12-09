const SCHEMA = 'ee2x-playerinfo-difficulty-v1';
function normalizeAiDifficulty(value, isComputer = true) {
  if (!isComputer || !value || value.schemaVersion !== SCHEMA) return null;
  if (value.status === 'conflict') return { schemaVersion: SCHEMA, raw: null, status: 'conflict' };
  if (!Number.isInteger(value.raw) || value.raw < 0 || value.raw > 255) return null;
  return { schemaVersion: SCHEMA, raw: value.raw };
}
function mergeAiDifficulty(previous, incoming) {
  const a = normalizeAiDifficulty(previous), b = normalizeAiDifficulty(incoming);
  if (!a) return b;
  if (!b) return a;
  return a.status === 'conflict' || b.status === 'conflict' || a.raw !== b.raw
    ? { schemaVersion: SCHEMA, raw: null, status: 'conflict' } : a;
}
module.exports = { normalizeAiDifficulty, mergeAiDifficulty, SCHEMA };
