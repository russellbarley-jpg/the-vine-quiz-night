'use strict';

const { parse } = require('csv-parse/sync');

const LETTER_MAP = { A: 0, B: 1, C: 2, D: 3 };

function parseCSV(buffer) {
  let rows;
  try {
    rows = parse(buffer, {
      columns:          true,
      skip_empty_lines: true,
      trim:             true,
    });
  } catch (e) {
    return { error: 'Could not parse CSV file. Make sure it is a valid CSV.' };
  }

  if (!rows.length) return { error: 'The CSV file has no rows.' };
  if (rows.length > 100) return { error: 'Maximum 100 questions per upload.' };

  const questions = [];

  for (let i = 0; i < rows.length; i++) {
    const row    = rows[i];
    const rowNum = i + 2; // 1-indexed, +1 for header

    const question = row.question || row.Question || '';
    const optA     = row.option_a || row.Option_A || row.option_a || '';
    const optB     = row.option_b || row.Option_B || '';
    const optC     = row.option_c || row.Option_C || '';
    const optD     = row.option_d || row.Option_D || '';
    const correct  = (row.correct || row.Correct || '').toString().toUpperCase().trim();
    const timeLimitRaw = row.time_limit || row.Time_Limit || '';

    if (!question.trim()) return { error: `Row ${rowNum}: "question" is empty.` };
    if (!optA.trim())     return { error: `Row ${rowNum}: "option_a" is empty.` };
    if (!optB.trim())     return { error: `Row ${rowNum}: "option_b" is empty.` };
    if (!optC.trim())     return { error: `Row ${rowNum}: "option_c" is empty.` };
    if (!optD.trim())     return { error: `Row ${rowNum}: "option_d" is empty.` };
    if (!correct)         return { error: `Row ${rowNum}: "correct" is empty.` };

    // Parse correct letters
    const letters = correct.split(',').map(l => l.trim()).filter(Boolean);
    const indices = [];
    for (const letter of letters) {
      if (!(letter in LETTER_MAP)) {
        return { error: `Row ${rowNum}: Invalid correct value "${letter}". Use A, B, C, or D.` };
      }
      const idx = LETTER_MAP[letter];
      if (indices.includes(idx)) return { error: `Row ${rowNum}: Duplicate correct answer "${letter}".` };
      indices.push(idx);
    }
    if (!indices.length) return { error: `Row ${rowNum}: No correct answer specified.` };

    let timeLimit = null;
    if (timeLimitRaw !== '' && timeLimitRaw !== undefined) {
      const t = parseInt(timeLimitRaw, 10);
      if (isNaN(t) || t < 5 || t > 300) {
        return { error: `Row ${rowNum}: time_limit must be between 5 and 300 seconds.` };
      }
      timeLimit = t;
    }

    questions.push({
      question:  question.trim(),
      options:   [optA.trim(), optB.trim(), optC.trim(), optD.trim()],
      correct:   indices.length === 1 ? indices : indices.sort((a, b) => a - b),
      timeLimit,
    });
  }

  return { questions };
}

module.exports = { parseCSV };
