// Loads data/questions/*.json as published questions with source "ai" (no admin review, agreed
// with the team). Questions already in the bank are skipped. Run seed:taxonomy first.
//   npm run seed:questions [-- --dry-run]
import { readdirSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Exam, Question, Subject, Topic } from '../src/models/index.js';
import { QUESTION_SOURCES, QUESTION_STATUS } from '../src/utils/constants.js';
import { duplicateKey, keysAlreadyInBank } from '../src/services/questionImportService.js';

const DIR = new URL('../data/questions/', import.meta.url);

const { values: args } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });

async function seedQuestions() {
  await connectDB();

  const [exams, subjects, topics] = await Promise.all([
    Exam.find().select('code').lean(),
    Subject.find().select('code').lean(),
    Topic.find().select('name subject').lean(),
  ]);
  const examId = new Map(exams.map((exam) => [exam.code, exam._id]));
  const subjectId = new Map(subjects.map((subject) => [subject.code, subject._id]));
  const topicId = new Map(topics.map((topic) => [`${topic.subject}|${topic.name}`, topic._id]));

  const files = readdirSync(DIR)
    .filter((name) => name.endsWith('.json'))
    .sort();
  if (!files.length) throw new Error('No files in data/questions. Run npm run questions:generate.');

  const now = new Date();
  let added = 0;
  let skipped = 0;

  for (const name of files) {
    const bank = JSON.parse(readFileSync(new URL(name, DIR), 'utf8'));
    const exam = examId.get(bank.exam);
    const subject = subjectId.get(bank.subject);
    if (!exam || !subject) {
      throw new Error(
        `${name}: ${bank.exam} ${bank.subject} not found. Run npm run seed:taxonomy.`,
      );
    }

    const docs = bank.questions.map((question) => {
      const topic = topicId.get(`${subject}|${question.topic}`);
      if (!topic) throw new Error(`${name}: topic "${question.topic}" not found`);
      return {
        exam,
        subject,
        topic,
        year: null,
        stem_text: question.stem_text,
        options: question.options,
        correct_option: question.correct_option,
        explanation_text: question.explanation_text,
        status: QUESTION_STATUS.PUBLISHED,
        // insertMany skips the publish step that sets this
        first_published_at: now,
        source: QUESTION_SOURCES.AI,
      };
    });

    const inBank = await keysAlreadyInBank(docs);
    const fresh = docs.filter((doc) => !inBank.has(duplicateKey(doc)));

    if (fresh.length && !args['dry-run']) await Question.insertMany(fresh);

    added += fresh.length;
    skipped += docs.length - fresh.length;
    console.log(`${name}: ${fresh.length} new, ${docs.length - fresh.length} already in the bank`);
  }

  const verb = args['dry-run'] ? 'Would add' : 'Added';
  console.log(`\n${verb} ${added} questions. Skipped ${skipped} already in the bank.`);
  await mongoose.disconnect();
}

seedQuestions().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
