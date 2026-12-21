// Display form of a person's name: the first letter of each part upper case, the rest left as typed, so
// "muhammad umar khan" → "Muhammad Umar Khan" while "McKay", "O'Brien" and "Al-Farsi" stay correct.
// Parts are split on spaces, hyphens and apostrophes (' and ’); extra spaces are collapsed.
// Used for display and exports only; the stored name is never changed.
export const capitaliseName = (name) =>
  String(name ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(^|[\s'’-])(\p{L})/gu, (_, sep, letter) => sep + letter.toUpperCase());
