// Writes AI questions to data/questions/<exam>-<subject>.json (load them with seed:questions).
//   npm run questions:generate [-- --exam WAEC --subject english,physics --per-subject 100]
//   npm run questions:generate -- --recheck   re-check saved questions and drop failures
// gpt-oss-120b writes, code checks the format, then gpt-oss-20b answers each one blind and any
// it disagrees with are dropped. Progress is saved per topic, so re-running resumes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { EXAMS, SUBJECTS } from '../data/taxonomy.js';
import { DailyLimitError, groqJson } from '../src/services/groqService.js';
import {
  checkDraft,
  checkPrompt,
  generatePrompt,
  isNearRepeat,
  leastUsedLabel,
  normalise,
  toQuestion,
  topicTargets,
} from '../src/services/aiQuestionService.js';

// 20b got too many answers wrong as a writer. qwen3 was too limited on the free plan to check.
const WRITER = 'openai/gpt-oss-120b';
const CHECKER = 'openai/gpt-oss-20b';
const BATCH = 6; // fits under 8,000 tokens a minute
const MAX_ROUNDS = 6; // tries per topic per run

const OUT_DIR = new URL('../data/questions/', import.meta.url);

const { values: args } = parseArgs({
  options: {
    exam: { type: 'string' },
    subject: { type: 'string' },
    'per-subject': { type: 'string', default: '100' },
    recheck: { type: 'boolean', default: false },
  },
});

const perSubject = Number(args['per-subject']);
const exams = EXAMS.map((exam) => exam.code).filter((code) => !args.exam || code === args.exam);
const wanted = args.subject?.split(',').map((code) => code.trim());
const subjects = Object.keys(SUBJECTS).filter((code) => !wanted || wanted.includes(code));
const unknown = wanted?.filter((code) => !SUBJECTS[code]) ?? [];
if (unknown.length) {
  console.error(`Unknown subject: ${unknown.join(', ')}. Use ${Object.keys(SUBJECTS).join(', ')}`);
  process.exit(1);
}
if (!exams.length || !subjects.length || !(perSubject > 0)) {
  console.error('Check --exam (JAMB or WAEC), --subject (e.g. physics) and --per-subject');
  process.exit(1);
}

const stats = { tokens: 0, kept: 0, badFormat: 0, wrongAnswer: 0, unsound: 0, repeat: 0 };

const fileFor = (exam, subject) => new URL(`${exam.toLowerCase()}-${subject}.json`, OUT_DIR);

function load(exam, subject) {
  const file = fileFor(exam, subject);
  if (!existsSync(file)) {
    return { exam, subject, checked_by: CHECKER, questions: [] };
  }
  return JSON.parse(readFileSync(file, 'utf8'));
}

function save(bank) {
  bank.checked_by = CHECKER;
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(fileFor(bank.exam, bank.subject), `${JSON.stringify(bank, null, 2)}\n`);
}

// Writes and checks one batch for a topic. Returns how many were kept.
async function round(bank, subjectName, topic, needed) {
  const inTopic = bank.questions.filter((question) => question.topic === topic);
  const seen = new Set(bank.questions.map((question) => normalise(question.stem_text)));

  // A couple extra, since some get dropped
  const count = Math.min(BATCH, needed + 2);
  const messages = generatePrompt({
    exam: bank.exam,
    subjectName,
    topic,
    count,
    avoid: inTopic.map((question) => question.stem_text),
  });
  const written = await groqJson({
    model: WRITER,
    messages,
    options: { reasoning_effort: 'medium', temperature: 0.9, max_completion_tokens: 6000 },
  });
  stats.tokens += written.usage?.total_tokens ?? 0;

  const candidates = [];
  for (const raw of written.data.questions ?? []) {
    const { problem, draft } = checkDraft(raw);
    if (problem) {
      stats.badFormat += 1;
      continue;
    }
    const nearby = [...bank.questions, ...candidates].map((question) => question.stem_text);
    if (seen.has(normalise(draft.question)) || isNearRepeat(draft.question, nearby)) {
      stats.repeat += 1;
      continue;
    }
    seen.add(normalise(draft.question));
    const label = leastUsedLabel([...bank.questions, ...candidates]);
    candidates.push({ ...toQuestion(draft, topic, label), written_by: WRITER });
  }
  if (!candidates.length) return 0;

  let kept = 0;
  for (const question of await passing(bank.exam, subjectName, candidates)) {
    if (kept >= needed) break;
    bank.questions.push({ ...question, verified: true });
    kept += 1;
  }
  stats.kept += kept;
  return kept;
}

// The questions where the checker agrees with our answer and finds no flaw
async function passing(exam, subjectName, questions) {
  const checked = await groqJson({
    model: CHECKER,
    messages: checkPrompt({ exam, subjectName, questions }),
    // Working first, then JSON. "high" ran out of room on a batch of 6.
    jsonMode: false,
    options: { temperature: 0, reasoning_effort: 'medium', max_completion_tokens: 6000 },
  });
  stats.tokens += checked.usage?.total_tokens ?? 0;
  const verdicts = new Map((checked.data.answers ?? []).map((item) => [Number(item.n), item]));

  return questions.filter((question, index) => {
    const verdict = verdicts.get(index + 1);
    if (!verdict || String(verdict.answer).trim().toUpperCase() !== question.correct_option) {
      stats.wrongAnswer += 1;
      return false;
    }
    if (verdict.sound === false) {
      stats.unsound += 1;
      return false;
    }
    return true;
  });
}

async function recheck() {
  for (const exam of exams) {
    for (const subject of subjects) {
      if (!existsSync(fileFor(exam, subject))) continue;
      const bank = load(exam, subject);
      const before = bank.questions.length;
      const todo = bank.questions.filter((question) => !question.verified);
      for (let i = 0; i < todo.length; i += BATCH) {
        const batch = todo.slice(i, i + BATCH);
        let good;
        try {
          good = new Set(await passing(exam, SUBJECTS[subject].name, batch));
        } catch (err) {
          if (err instanceof DailyLimitError) throw err;
          console.log(`  ${exam} ${subject}: batch failed, ${err.message}`);
          continue;
        }
        for (const question of batch) {
          if (good.has(question)) question.verified = true;
        }
        bank.questions = bank.questions.filter(
          (question) => !batch.includes(question) || good.has(question),
        );
        save(bank);
      }
      console.log(`${exam} ${SUBJECTS[subject].name}: kept ${bank.questions.length} of ${before}`);
    }
  }
  return [];
}

async function generate() {
  const short = [];

  for (const exam of exams) {
    for (const subject of subjects) {
      const { name: subjectName, topics } = SUBJECTS[subject];
      const bank = load(exam, subject);
      const targets = topicTargets(topics, perSubject);

      for (const topic of topics) {
        let rounds = 0;
        let have = bank.questions.filter((question) => question.topic === topic).length;
        while (have < targets[topic] && rounds < MAX_ROUNDS) {
          rounds += 1;
          try {
            have += await round(bank, subjectName, topic, targets[topic] - have);
          } catch (err) {
            // One bad reply shouldn't stop the run
            if (err instanceof DailyLimitError) throw err;
            console.log(`  ${exam} ${subject} "${topic}": round failed, ${err.message}`);
            continue;
          }
          save(bank);
        }
        if (have < targets[topic])
          short.push(`${exam} ${subject} "${topic}": ${have}/${targets[topic]}`);
      }

      console.log(`${exam} ${subjectName}: ${bank.questions.length} questions`);
    }
  }

  return short;
}

function report(short) {
  console.log(
    `\nKept ${stats.kept} new. Thrown away: ${stats.wrongAnswer} answer disagreed, ` +
      `${stats.unsound} flawed, ${stats.badFormat} bad format, ${stats.repeat} repeats. ` +
      `Tokens used: ${stats.tokens}.`,
  );
  if (short.length) {
    console.log('\nThese topics are still short. Run the same command again to top them up:');
    for (const line of short) console.log(`  ${line}`);
  }
}

(args.recheck ? recheck() : generate()).then(report).catch((err) => {
  if (err instanceof DailyLimitError) {
    console.error(`\nGroq's daily limit is used up. Progress is saved, run this again tomorrow.`);
    console.error(err.message);
    report([]);
    process.exit(2);
  }
  console.error(err);
  process.exit(1);
});
