'use strict';

function parseJSON(buffer) {
  let data;
  try {
    data = JSON.parse(buffer.toString('utf8'));
  } catch (e) {
    return { error: 'Invalid JSON file.' };
  }

  if (!Array.isArray(data)) return { error: 'JSON must be an array of questions.' };
  if (!data.length)         return { error: 'No questions found in the JSON file.' };
  if (data.length > 100)    return { error: 'Maximum 100 questions per upload.' };

  const questions = [];

  for (let i = 0; i < data.length; i++) {
    const q      = data[i];
    const rowNum = i + 1;

    if (typeof q.question !== 'string' || !q.question.trim()) {
      return { error: `Question ${rowNum}: "question" must be a non-empty string.` };
    }
    if (!Array.isArray(q.options) || q.options.length !== 4) {
      return { error: `Question ${rowNum}: "options" must be an array of exactly 4 strings.` };
    }
    for (let j = 0; j < 4; j++) {
      if (typeof q.options[j] !== 'string' || !q.options[j].trim()) {
        return { error: `Question ${rowNum}: option ${j + 1} is empty or not a string.` };
      }
    }

    // correct can be a single integer or an array of integers
    const correct = q.correct;
    let correctNorm;
    if (Array.isArray(correct)) {
      if (!correct.length) return { error: `Question ${rowNum}: "correct" array is empty.` };
      for (const c of correct) {
        if (typeof c !== 'number' || c < 0 || c > 3) {
          return { error: `Question ${rowNum}: Each value in "correct" must be 0–3.` };
        }
      }
      correctNorm = correct.length === 1 ? correct[0] : [...correct].sort((a, b) => a - b);
    } else if (typeof correct === 'number') {
      if (correct < 0 || correct > 3) {
        return { error: `Question ${rowNum}: "correct" must be 0–3.` };
      }
      correctNorm = correct;
    } else {
      return { error: `Question ${rowNum}: "correct" must be a number or array of numbers.` };
    }

    let timeLimit = null;
    if (q.timeLimit !== undefined && q.timeLimit !== null) {
      if (typeof q.timeLimit !== 'number' || q.timeLimit < 5 || q.timeLimit > 300) {
        return { error: `Question ${rowNum}: "timeLimit" must be between 5 and 300.` };
      }
      timeLimit = q.timeLimit;
    }

    questions.push({
      question:  q.question.trim(),
      options:   q.options.map(o => o.trim()),
      correct:   correctNorm,
      timeLimit,
    });
  }

  return { questions };
}

module.exports = { parseJSON };
