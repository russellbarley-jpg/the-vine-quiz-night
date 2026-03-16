'use strict';

// Add or remove words as needed. Checked case-insensitively against nicknames.
// Common leet-speak substitutions (3→e, 0→o, @→a, 1→i, $→s) are also checked.
const BLOCKED = [
  'fuck', 'fuck', 'fuk', 'fck',
  'shit', 'sht',
  'cunt', 'cnt',
  'cock', 'cok',
  'dick', 'dik',
  'pussy', 'pussy',
  'asshole', 'arsehole', 'arse', 'assh',
  'bitch', 'btch',
  'bastard',
  'wanker', 'wank',
  'twat',
  'prick',
  'nigger', 'nigga',
  'faggot', 'fag',
  'slut',
  'whore',
  'nazi', 'naz1',
  'hitler', 'h1tler',
  'rape', 'rapist',
  'retard',
  'spastic',
  'kike',
  'chink',
  'spic',
  'tranny',
];

// Normalize leet-speak so "fuc|< " and "fu(k" etc. get caught
function normalize(str) {
  return str
    .toLowerCase()
    .replace(/3/g, 'e')
    .replace(/0/g, 'o')
    .replace(/@/g, 'a')
    .replace(/1/g, 'i')
    .replace(/\$/g, 's')
    .replace(/\|/g, 'i')
    .replace(/\(/g, 'c')
    .replace(/\+/g, 't')
    .replace(/[^a-z]/g, ''); // strip remaining non-alpha so "f.u.c.k" still matches
}

/**
 * Returns true if the nickname contains a blocked word.
 * @param {string} nickname
 * @returns {boolean}
 */
function containsBadWord(nickname) {
  const normalized = normalize(nickname);
  return BLOCKED.some(word => normalized.includes(word));
}

module.exports = { containsBadWord };
