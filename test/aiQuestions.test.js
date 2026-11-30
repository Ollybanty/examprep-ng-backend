// AI question rules, plus a check of every file in data/questions
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  checkDraft,
  explanationPrompt,
  leastUsedLabel,
  normalise,
  readExplanationReply,
  toQuestion,
  topicTargets,
} from '../src/services/aiQuestionService.js';
import { EXAMS, SUBJECTS } from '../data/taxonomy.js';
import { OPTION_LABELS } from '../src/utils/constants.js';

const good = {
  question: 'A car travels 100 m in 5 s. What is its speed?',
  correct_answer: '20 m/s',
  wrong_answers: ['500 m/s', '5 m/s', '25 m/s'],
  explanation: 'Speed = distance ÷ time = 100 ÷ 5 = 20 m/s.',
};

test('checkDraft: a good question passes', () => {
  assert.ok(checkDraft(good).draft);
});

test('checkDraft: needs exactly 3 different wrong answers', () => {
  assert.ok(checkDraft({ ...good, wrong_answers: ['5 m/s', '25 m/s'] }).problem);
  assert.ok(checkDraft({ ...good, wrong_answers: ['5 m/s', '5 M/S', '25 m/s'] }).problem);
  assert.ok(checkDraft({ ...good, wrong_answers: ['20 m/s', '5 m/s', '25 m/s'] }).problem);
});

test('checkDraft: rejects "none of the above", option letters and LaTeX', () => {
  assert.ok(
    checkDraft({ ...good, wrong_answers: ['5 m/s', '25 m/s', 'None of the above'] }).problem,
  );
  assert.ok(
    checkDraft({ ...good, explanation: 'Option B is right because 100 ÷ 5 = 20.' }).problem,
  );
  assert.ok(
    checkDraft({ ...good, explanation: 'Speed is \\frac{100}{5} which is 20 m/s.' }).problem,
  );
});

test('checkDraft: a single dollar sign is fine', () => {
  assert.ok(checkDraft({ ...good, question: 'If $1 = ₦1,500, what is $20 in naira?' }).draft);
});

test('toQuestion: the right answer sits at the chosen letter', () => {
  const question = toQuestion(checkDraft(good).draft, 'Motion', 'C');
  assert.equal(question.correct_option, 'C');
  assert.equal(question.options.find((option) => option.label === 'C').text, '20 m/s');
  assert.deepEqual(
    question.options.map((option) => option.label),
    OPTION_LABELS,
  );
});

test('leastUsedLabel spreads answers over A to D', () => {
  assert.equal(leastUsedLabel([]), 'A');
  assert.equal(leastUsedLabel([{ correct_option: 'A' }, { correct_option: 'B' }]), 'C');
});

test('topicTargets: 100 over 16 topics adds up to 100', () => {
  const targets = topicTargets(SUBJECTS.physics.topics, 100);
  assert.equal(
    Object.values(targets).reduce((a, b) => a + b, 0),
    100,
  );
  assert.ok(Object.values(targets).every((n) => n === 6 || n === 7));
});

// ---------- drafting an explanation ----------

const marked = {
  stem_text: 'A car travels 100 m in 5 s. What is its speed?',
  options: [
    { label: 'A', text: '10 m/s' },
    { label: 'B', text: '20 m/s' },
    { label: 'C', text: '500 m/s' },
  ],
  correct_option: 'B',
};
const topics = [
  { _id: 't1', name: 'Motion' },
  { _id: 't2', name: "Newton's Laws of Motion" },
];

test('explanationPrompt: lists topics only when asked to choose one', () => {
  const withTopics = explanationPrompt({
    examName: 'JAMB (UTME)',
    subjectName: 'Physics',
    question: marked,
    topics,
  });
  assert.match(withTopics[1].content, /"Motion"/);
  assert.match(withTopics[1].content, /marked B/);
  const without = explanationPrompt({
    examName: 'JAMB (UTME)',
    subjectName: 'Physics',
    question: marked,
    topics: [],
  });
  assert.doesNotMatch(without[1].content, /topic/i);
});

test('readExplanationReply: agrees, and matches the topic ignoring case', () => {
  const draft = readExplanationReply(
    { your_answer: 'b', explanation: ' Speed = 100 ÷ 5 = 20 m/s. ', topic: 'motion' },
    marked,
    topics,
  );
  assert.deepEqual(draft, {
    explanation: 'Speed = 100 ÷ 5 = 20 m/s.',
    ai_answer: 'B',
    agrees_with_answer: true,
    suggested_topic: { _id: 't1', name: 'Motion' },
  });
});

test('readExplanationReply: disagreeing, an unknown topic and a bad letter', () => {
  const disagrees = readExplanationReply({ your_answer: 'A', explanation: 'x' }, marked, topics);
  assert.equal(disagrees.agrees_with_answer, false);
  const madeUp = readExplanationReply(
    { your_answer: 'B', explanation: 'x', topic: 'Kinematics' },
    marked,
    topics,
  );
  assert.equal(madeUp.suggested_topic, null);
  const badLetter = readExplanationReply({ your_answer: 'D', explanation: 'x' }, marked, topics);
  assert.equal(badLetter.ai_answer, null);
  assert.equal(badLetter.agrees_with_answer, null);
});

test('readExplanationReply: no explanation throws', () => {
  assert.throws(() => readExplanationReply({ your_answer: 'B', explanation: '  ' }, marked, []));
});

// ---------- every question file ----------

const dir = new URL('../data/questions/', import.meta.url);
let files = [];
try {
  files = readdirSync(dir).filter((name) => name.endsWith('.json'));
} catch {}

for (const name of files) {
  test(`data/questions/${name} is valid`, () => {
    const bank = JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
    assert.ok(
      EXAMS.some((exam) => exam.code === bank.exam),
      `unknown exam ${bank.exam}`,
    );
    const subject = SUBJECTS[bank.subject];
    assert.ok(subject, `unknown subject ${bank.subject}`);

    const seen = new Set();
    bank.questions.forEach((question, index) => {
      const where = `question ${index + 1}`;
      assert.ok(
        subject.topics.includes(question.topic),
        `${where}: unknown topic ${question.topic}`,
      );
      assert.ok(question.stem_text?.trim(), `${where}: no question text`);
      assert.deepEqual(
        question.options.map((option) => option.label),
        OPTION_LABELS,
        `${where}: options must be A to D`,
      );
      assert.ok(
        question.options.every((option) => option.text?.trim()),
        `${where}: empty option`,
      );
      assert.ok(OPTION_LABELS.includes(question.correct_option), `${where}: bad correct_option`);
      assert.ok(question.explanation_text?.trim(), `${where}: no explanation`);
      const key = normalise(question.stem_text);
      assert.ok(!seen.has(key), `${where}: repeats an earlier question`);
      seen.add(key);
    });
  });
}
