// Prompts and checks for AI written questions (scripts/generateQuestions.js)
import { OPTION_LABELS } from '../utils/constants.js';

export const EXAM_STYLE = {
  JAMB: {
    fullName: 'JAMB UTME (Unified Tertiary Matriculation Examination)',
    style:
      'UTME questions are short and direct. A prepared student should answer each in under a minute.',
  },
  WAEC: {
    fullName: 'WAEC WASSCE (West African Senior School Certificate Examination)',
    style:
      'WASSCE objective questions follow the SSS syllabus. They can be a little longer than UTME questions and often test understanding as well as recall.',
  },
};

const TOPIC_NOTES = {
  Comprehension:
    'Each question must include its own short passage (60 to 120 words), then the question about it. Every passage must be about a different subject.',
  Summary:
    'Each question must include its own short passage (60 to 120 words), then ask which option best summarises it or a part of it. Every passage must be about a different subject.',
  'Vowels and Consonants':
    'Show the sound being tested by writing those letters in CAPITALS, and say so in the question, e.g. "Choose the word that has the same vowel sound as the letters in capitals: bEAt". The right option must be a different word from the one in the question.',
  'Stress and Intonation':
    'Show stress by writing the stressed syllable or word in CAPITALS, and say so in the question.',
  Rhymes: 'Ask which option rhymes with a given word. Use common English words.',
};

export function generatePrompt({ exam, subjectName, topic, count, avoid }) {
  const { fullName, style } = EXAM_STYLE[exam];
  const system = `You write original multiple choice practice questions for Nigerian secondary school students preparing for the ${fullName}.

Rules for every question:
- It stays within the ${exam} syllabus for ${subjectName}, nothing beyond it. Only Mathematics questions may use calculus. ${style}
- It is original. Write in the style of past papers, but never copy a real past question.
- It has exactly one correct answer and three wrong answers. Wrong answers should be believable, for example common mistakes or wrong working.
- Never use "all of the above", "none of the above", or options that refer to other options.
- It must not need a diagram, picture, graph or table to answer.
- Each question stands alone. Give every value it needs, and never refer to another question ("the same reaction", "the previous question").
- Use British spelling, as Nigerian schools do (colour, summarise, centre).
- Plain text only. Write maths with Unicode (x², 2⁵, √, π, ×, ÷, ≤, °) and number bases with subscripts (101101₂), never ^ or _. Write naira as ₦. No LaTeX, no markdown.
- The explanation is 1 to 4 sentences. For calculations, show the working. Never mention option letters or positions ("the first option"), because the options are shuffled.
- Use Nigerian names, places or naira in about one question in four, where it fits naturally. Don't add a place just for colour.
- Pitch it at SSS3 level, as in the real exam, not primary school. Mix the difficulty: some easy, mostly medium, a few hard.

Reply with JSON only, in this shape:
{"questions":[{"question":"...","correct_answer":"...","wrong_answers":["...","...","..."],"explanation":"..."}]}`;

  const lines = [
    `Write ${count} different ${exam} ${subjectName} questions on the topic "${topic}".`,
  ];
  if (TOPIC_NOTES[topic]) lines.push(TOPIC_NOTES[topic]);
  if (avoid.length) {
    lines.push(
      'These questions already exist. Test different ideas, not the same ones reworded:',
      ...avoid.map((stem) => `- ${stem.slice(0, 140)}`),
    );
  }
  return [
    { role: 'system', content: system },
    { role: 'user', content: lines.join('\n') },
  ];
}

// The checker isn't told our answer
export function checkPrompt({ exam, subjectName, questions }) {
  const system = `You are an experienced ${exam} ${subjectName} examiner. Work out each multiple choice question step by step, showing your working briefly.
Also judge if the question is sound. It is NOT sound if more than one option is correct, no option is correct, it contains a factual or calculation error, or it is too unclear to answer.

After your working, end your reply with this JSON on its own line:
{"answers":[{"n":1,"answer":"B","sound":true}]}`;

  const text = questions
    .map((question, index) => {
      const options = question.options.map((option) => `${option.label}. ${option.text}`);
      return [`Question ${index + 1}: ${question.stem_text}`, ...options].join('\n');
    })
    .join('\n\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: text },
  ];
}

const LIMITS = { stem: 2000, option: 500, explanation: 1500 };

export const normalise = (text) =>
  String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, '');

const words = (text) => new Set(normalise(text).match(/[\p{L}\p{N}]+/gu) ?? []);

// Word overlap with any of `others`. Retold passages scored 0.29 to 0.57 in a trial and different
// ones under 0.13. Short questions need a closer match, as they often differ only in the numbers.
export function isNearRepeat(text, others) {
  const mine = words(text);
  const threshold = mine.size >= 40 ? 0.25 : 0.85;
  return others.some((other) => {
    const theirs = words(other);
    let shared = 0;
    for (const word of mine) if (theirs.has(word)) shared += 1;
    return shared / (mine.size + theirs.size - shared) >= threshold;
  });
}

const BANNED = [
  [/\b(all|none|both|neither) of (the )?(above|these|them)\b/i, 'uses "all/none of the above"'],
  [/\b[Oo]ptions? [A-D]\b|\b[Aa]nswer (is )?[A-D]\b/, 'refers to an option letter'],
  // A single $ is fine (dollars)
  [/\\(frac|sqrt|times|div|cdot|left|right|text|mathrm)\b|\$\$|\\\(|\\\[/, 'uses LaTeX'],
  // 2^5 and 101101_2 should be 2⁵ and 101101₂. 2^(1/12), v_max and "____" blanks are fine.
  [/\^\{|[\p{L}\p{N})]\^[\p{L}\p{N}]|[\p{L}\p{N})]_\d/u, 'uses ^ or _ for maths'],
  [/\b(diagram|figure|graph|picture|table) (below|above|shown)\b/i, 'needs a picture'],
  [
    /\b(previous|above|earlier|last) question\b|\bthe same (reaction|equation|circuit|data)\b/i,
    'depends on another question',
  ],
];

// Returns { problem } or { draft }
export function checkDraft(raw) {
  const question = String(raw?.question ?? '').trim();
  const correct = String(raw?.correct_answer ?? '').trim();
  const explanation = String(raw?.explanation ?? '').trim();
  const wrong = Array.isArray(raw?.wrong_answers)
    ? raw.wrong_answers.map((text) => String(text ?? '').trim())
    : [];

  if (question.length < 10 || question.length > LIMITS.stem)
    return { problem: 'bad question length' };
  if (!correct || correct.length > LIMITS.option) return { problem: 'bad correct answer' };
  if (wrong.length !== 3 || wrong.some((text) => !text || text.length > LIMITS.option)) {
    return { problem: 'needs exactly 3 wrong answers' };
  }
  if (new Set([correct, ...wrong].map(normalise)).size !== 4) {
    return { problem: 'options are not all different' };
  }
  if (explanation.length < 20 || explanation.length > LIMITS.explanation) {
    return { problem: 'bad explanation length' };
  }

  const all = [question, correct, ...wrong, explanation].join('\n');
  for (const [pattern, problem] of BANNED) {
    if (pattern.test(all)) return { problem };
  }
  // Positions change when the options are shuffled
  if (
    /\b(first|second|third|fourth|last) (option|sentence|word|answer|choice)\b/i.test(explanation)
  ) {
    return { problem: 'explanation refers to an option by position' };
  }

  return { draft: { question, correct, wrong, explanation } };
}

export function toQuestion(draft, topic, correctLabel) {
  const wrong = [...draft.wrong].sort(() => Math.random() - 0.5);
  const options = OPTION_LABELS.map((label) => ({
    label,
    text: label === correctLabel ? draft.correct : wrong.shift(),
  }));
  return {
    topic,
    stem_text: draft.question,
    options,
    correct_option: correctLabel,
    explanation_text: draft.explanation,
  };
}

// Spreads the right answers evenly over A to D
export function leastUsedLabel(questions) {
  const counts = Object.fromEntries(OPTION_LABELS.map((label) => [label, 0]));
  for (const question of questions) counts[question.correct_option] += 1;
  return OPTION_LABELS.reduce((best, label) => (counts[label] < counts[best] ? label : best));
}

export function topicTargets(topics, total) {
  const base = Math.floor(total / topics.length);
  const spare = total % topics.length;
  return Object.fromEntries(topics.map((topic, index) => [topic, base + (index < spare ? 1 : 0)]));
}

// ---------- Admin "Draft explanation" button ----------
// The AI answers first, so it can warn when it disagrees with the marked answer

export function explanationPrompt({ examName, subjectName, question, topics }) {
  const system = `You help the admins of ExamPrep NG, a Nigerian JAMB and WAEC practice app, write explanations for multiple choice questions. Students read the explanation straight after answering, so it should teach, not just state the answer.`;

  const lines = [
    `Exam: ${examName}`,
    `Subject: ${subjectName}`,
    '',
    `Question: ${question.stem_text}`,
    ...question.options.map((option) => `${option.label}. ${option.text}`),
    '',
    `The admin marked ${question.correct_option} as the correct answer.`,
    '',
    'Do this:',
    '1. Work out the correct answer yourself, carefully, without assuming the admin is right.',
    '2. Write an explanation for students of why the correct answer is right. 1 to 4 sentences. For calculations, show the working. Use British spelling. Plain text only: write maths with Unicode (x², 2⁵, R₁, √, π, ×, ÷, ₦), no LaTeX, no markdown. You may refer to options by their letters.',
    '   If you think the admin marked the wrong option, explain the answer you think is correct.',
  ];
  if (topics.length) {
    lines.push(
      `3. Choose the one topic this question belongs to, copied exactly from this list: ${topics.map((topic) => `"${topic.name}"`).join(', ')}`,
    );
  }
  lines.push(
    '',
    'Reply with JSON only, in this shape:',
    topics.length
      ? '{"your_answer":"B","explanation":"...","topic":"..."}'
      : '{"your_answer":"B","explanation":"..."}',
  );

  return [
    { role: 'system', content: system },
    { role: 'user', content: lines.join('\n') },
  ];
}

const EXPLANATION_MAX = 5000;

// Throws if there's no explanation
export function readExplanationReply(data, question, topics) {
  const explanation = String(data?.explanation ?? '').trim();
  if (!explanation) throw new Error('The AI reply had no explanation');

  const letter = String(data?.your_answer ?? '')
    .trim()
    .toUpperCase();
  const aiAnswer = question.options.some((option) => option.label === letter) ? letter : null;

  // Only a topic from the list
  const wanted = normalise(data?.topic);
  const topic = wanted ? (topics.find((item) => normalise(item.name) === wanted) ?? null) : null;

  return {
    explanation: explanation.slice(0, EXPLANATION_MAX),
    ai_answer: aiAnswer,
    agrees_with_answer: aiAnswer ? aiAnswer === question.correct_option : null,
    suggested_topic: topic ? { _id: topic._id, name: topic.name } : null,
  };
}
