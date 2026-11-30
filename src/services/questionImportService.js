import { parse } from 'csv-parse/sync';
import { Exam, Question, Subject, Topic } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { OPTION_LABELS } from '../utils/constants.js';

// The columns in templates/questions-template.csv (DEC-04)
export const CSV_COLUMNS = [
  'exam',
  'subject',
  'topic',
  'year',
  'stem_text',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'correct_option',
  'explanation_text',
];

export const CSV_MAX_ROWS = 500;

// Same limits as creating a question by hand (questionValidators.js)
const MAX = { stem_text: 2000, option: 500, explanation_text: 5000 };

// Ignores case and extra spaces
const key = (text) =>
  String(text ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

// One object per row, keyed by column name. A problem with the file itself is a 400.
export function readQuestionsCsv(buffer) {
  let rows;
  try {
    rows = parse(buffer, {
      // "Option A" becomes "option_a"
      columns: (header) => header.map((name) => key(name).replace(/ /g, '_')),
      bom: true, // Excel adds one when saving as CSV
      trim: true,
      skip_empty_lines: true,
      // A short or long row is reported for that row, not for the whole file
      relax_column_count: true,
    });
  } catch (err) {
    throw new AppError(400, 'INVALID_CSV', `This file could not be read as a CSV: ${err.message}`);
  }

  if (rows.length === 0) {
    throw new AppError(400, 'EMPTY_CSV', 'The file has no questions in it');
  }

  const headers = Object.keys(rows[0]);
  const missing = CSV_COLUMNS.filter((column) => !headers.includes(column));
  if (missing.length) {
    throw new AppError(
      400,
      'MISSING_COLUMNS',
      `The file is missing these columns: ${missing.join(', ')}. Use the template.`,
    );
  }

  // Refused whole, so nothing is half done
  if (rows.length > CSV_MAX_ROWS) {
    throw new AppError(
      400,
      'TOO_MANY_ROWS',
      `The file has ${rows.length} questions. Upload at most ${CSV_MAX_ROWS} at a time.`,
    );
  }

  return rows;
}

// Loads the whole (small) catalog once instead of querying per row. Found by code or name.
export async function buildCatalogLookup() {
  const [exams, subjects, topics] = await Promise.all([
    Exam.find({ is_active: true }).select('name code').lean(),
    Subject.find({ is_active: true }).select('name code exams').lean(),
    Topic.find({ is_active: true }).select('name subject').lean(),
  ]);

  const examBy = new Map();
  for (const exam of exams) {
    examBy.set(key(exam.code), exam);
    examBy.set(key(exam.name), exam);
  }
  const subjectBy = new Map();
  for (const subject of subjects) {
    subjectBy.set(key(subject.code), subject);
    subjectBy.set(key(subject.name), subject);
  }
  // Topic names are only unique inside a subject
  const topicBy = new Map();
  for (const topic of topics) {
    topicBy.set(`${topic.subject}|${key(topic.name)}`, topic);
  }

  return {
    exam: (text) => examBy.get(key(text)),
    subject: (text) => subjectBy.get(key(text)),
    topic: (subjectId, text) => topicBy.get(`${subjectId}|${key(text)}`),
  };
}

// Returns { problems } listing everything wrong with the row, or { question } ready to save
export function checkRow(row, lookup) {
  const problems = [];

  const exam = row.exam ? lookup.exam(row.exam) : null;
  if (!row.exam) problems.push('exam is missing');
  else if (!exam) problems.push(`exam "${row.exam}" was not found`);

  const subject = row.subject ? lookup.subject(row.subject) : null;
  if (!row.subject) problems.push('subject is missing');
  else if (!subject) problems.push(`subject "${row.subject}" was not found`);
  else if (exam && !subject.exams.some((id) => String(id) === String(exam._id))) {
    problems.push(`${subject.name} is not offered for ${exam.code}`);
  }

  // topic, year and explanation are optional on a draft
  let topic = null;
  if (row.topic && subject) {
    topic = lookup.topic(subject._id, row.topic);
    if (!topic) problems.push(`topic "${row.topic}" is not part of ${subject.name}`);
  }

  let year = null;
  if (row.year) {
    year = Number(row.year);
    const thisYear = new Date().getFullYear();
    if (!Number.isInteger(year) || year < 1970 || year > thisYear) {
      problems.push(`year must be between 1970 and ${thisYear}`);
      year = null;
    }
  }

  if (!row.stem_text) problems.push('stem_text is missing');
  else if (row.stem_text.length > MAX.stem_text) {
    problems.push(`stem_text must be at most ${MAX.stem_text} characters`);
  }

  // A and B are needed. D can't be filled if C is empty.
  const REQUIRED = ['A', 'B'];
  const options = [];
  let gap = false;
  for (const label of OPTION_LABELS) {
    const column = `option_${label.toLowerCase()}`;
    const text = row[column] ?? '';
    if (!text) {
      if (REQUIRED.includes(label)) problems.push(`${column} is missing`);
      else gap = true;
      continue;
    }
    if (gap) {
      problems.push(`${column} is filled but option_c is empty`);
      continue;
    }
    if (text.length > MAX.option) {
      problems.push(`${column} must be at most ${MAX.option} characters`);
    }
    options.push({ label, text });
  }

  const correct = String(row.correct_option ?? '').toUpperCase();
  if (!correct) problems.push('correct_option is missing');
  else if (!OPTION_LABELS.includes(correct)) {
    problems.push(`correct_option must be one of ${OPTION_LABELS.join(', ')}`);
  } else if (!REQUIRED.includes(correct) && !options.some((option) => option.label === correct)) {
    // A and B are already reported as missing above
    problems.push(`correct_option is ${correct} but option_${correct.toLowerCase()} is empty`);
  }

  const explanation = row.explanation_text ?? '';
  if (explanation.length > MAX.explanation_text) {
    problems.push(`explanation_text must be at most ${MAX.explanation_text} characters`);
  }

  if (problems.length) return { problems };

  return {
    question: {
      exam: exam._id,
      subject: subject._id,
      topic: topic?._id ?? null,
      year,
      stem_text: row.stem_text,
      options,
      correct_option: correct,
      explanation_text: explanation,
    },
  };
}

// Same exam, subject and text counts as the same question
export const duplicateKey = (question) =>
  `${question.exam}|${question.subject}|${key(question.stem_text)}`;

// Duplicate keys already in the bank, in one query. The collation ignores case.
export async function keysAlreadyInBank(questions) {
  if (!questions.length) return new Set();

  const groups = new Map(); // "exam|subject": { exam, subject, stems }
  for (const question of questions) {
    const groupKey = `${question.exam}|${question.subject}`;
    if (!groups.has(groupKey)) {
      groups.set(groupKey, { exam: question.exam, subject: question.subject, stems: [] });
    }
    groups.get(groupKey).stems.push(question.stem_text);
  }

  const existing = await Question.find({
    $or: [...groups.values()].map(({ exam, subject, stems }) => ({
      exam,
      subject,
      stem_text: { $in: stems },
    })),
  })
    .select('exam subject stem_text')
    .collation({ locale: 'en', strength: 2 })
    .lean();
  return new Set(existing.map(duplicateKey));
}
