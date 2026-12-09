// to be handled by: Oladele Ogunyemi
import { Subject, UsageCounter } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { PLAN_TIERS, RULES } from '../utils/constants.js';

// Free plan: 50 practice questions and 1 CBT mock a day in each exam and subject (DEC 09).
// Pro: unlimited, but still counted. Limits reset at midnight Lagos time (DEC 05).

// 'en-CA' formats dates as 2026-11-21, the key format we store
const lagosDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: RULES.QUOTA_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const getDayKey = (date = new Date()) => lagosDate.format(date);

// Lagos is always UTC+1
export function nextResetTime(dayKey = getDayKey()) {
  const midnight = new Date(`${dayKey}T00:00:00+01:00`);
  return new Date(midnight.getTime() + 24 * 60 * 60 * 1000);
}

const isPro = (user) => user.plan_tier === PLAN_TIERS.PRO;

const PRACTICE_LIMIT_MESSAGE = `Free plan: ${RULES.FREE_PRACTICE_PER_SUBJECT_PER_DAY} practice questions a day in each subject. Practise another subject, come back tomorrow, or upgrade to Pro`;

const quotaError = (message) => new AppError(403, 'QUOTA_EXCEEDED', message);

const usageKey = (user, examId, subjectId) => ({
  user: user._id,
  day: getDayKey(),
  exam: examId,
  subject: subjectId,
});

// Subjects picked at onboarding that this exam offers
async function pickedSubjects(user, examId) {
  const ids = await Subject.distinct('_id', {
    _id: { $in: user.selected_subjects ?? [] },
    exams: examId,
    is_active: true,
  });
  return ids.map(String);
}

const mockUsedUp = (counter) =>
  (counter?.cbt_mocks_started ?? 0) >= RULES.FREE_CBT_PER_SUBJECT_PER_DAY;

// Infinity for Pro. startSession uses this to shorten a session when few questions are left.
export async function getPracticeRemaining(user, examId, subjectId) {
  if (isPro(user)) return Infinity;

  const counter = await UsageCounter.findOne(usageKey(user, examId, subjectId));
  const used = counter?.practice_questions_answered ?? 0;
  return Math.max(RULES.FREE_PRACTICE_PER_SUBJECT_PER_DAY - used, 0);
}

export async function checkPracticeQuota(user, examId, subjectId) {
  if ((await getPracticeRemaining(user, examId, subjectId)) === 0) {
    throw quotaError(PRACTICE_LIMIT_MESSAGE);
  }
}

// Checks the limit and adds 1 in one database step, so two quick requests can't both pass at 49
async function incrementIfUnder(key, field, limit) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await UsageCounter.findOneAndUpdate(
        { ...key, [field]: { $lt: limit } },
        { $inc: { [field]: 1 } },
        { upsert: true },
      );
      return true;
    } catch (err) {
      if (err.code !== 11000) throw err;

      // 11000 means the row exists: either we're at the limit, or another request created
      // today's first row a moment before us. The real count tells us which one.
      const current = await UsageCounter.findOne(key);
      if (current && current[field] >= limit) return false;
    }
  }
  return false;
}

// No limit, for Pro. On 11000 another request just created the row, so add again.
async function increment(key, field) {
  const add = () => UsageCounter.updateOne(key, { $inc: { [field]: 1 } }, { upsert: true });
  try {
    await add();
  } catch (err) {
    if (err.code !== 11000) throw err;
    await add();
  }
}

// Called the first time a student answers a practice question
export async function usePracticeQuestion(user, examId, subjectId) {
  const key = usageKey(user, examId, subjectId);
  if (isPro(user)) return increment(key, 'practice_questions_answered');

  const added = await incrementIfUnder(
    key,
    'practice_questions_answered',
    RULES.FREE_PRACTICE_PER_SUBJECT_PER_DAY,
  );
  if (!added) throw quotaError(PRACTICE_LIMIT_MESSAGE);
}

async function mockLimitMessage(user, exam, subject) {
  const picked = await pickedSubjects(user, exam._id);
  const counters = await UsageCounter.find({
    user: user._id,
    day: getDayKey(),
    exam: exam._id,
    subject: { $in: picked },
  }).lean();
  const done = counters.filter(mockUsedUp).length;

  if (picked.length > 0 && done >= picked.length) {
    return `Free plan: you've used today's mock in all your ${exam.code} subjects. Come back tomorrow or upgrade to Pro for unlimited mocks`;
  }
  return `Free plan: ${RULES.FREE_CBT_PER_SUBJECT_PER_DAY} mock a day in each subject, and you've done ${subject.name} today. Try another subject, come back tomorrow, or upgrade to Pro`;
}

export async function useCbtQuota(user, exam, subject) {
  const key = usageKey(user, exam._id, subject._id);
  if (isPro(user)) return increment(key, 'cbt_mocks_started');

  const added = await incrementIfUnder(
    key,
    'cbt_mocks_started',
    RULES.FREE_CBT_PER_SUBJECT_PER_DAY,
  );
  if (!added) throw quotaError(await mockLimitMessage(user, exam, subject));
}

// Every picked subject, plus any other used today. Limits are null for Pro.
// mocks.limit is one mock for each picked subject.
export async function getTodayUsage(user, examId) {
  const day = getDayKey();
  const pro = isPro(user);
  const picked = examId ? await pickedSubjects(user, examId) : [];
  const counters = examId
    ? await UsageCounter.find({ user: user._id, day, exam: examId }).lean()
    : [];
  const counterBySubject = new Map(counters.map((c) => [String(c.subject), c]));

  const practiceLimit = pro ? null : RULES.FREE_PRACTICE_PER_SUBJECT_PER_DAY;
  const mockLimit = pro ? null : RULES.FREE_CBT_PER_SUBJECT_PER_DAY;
  const left = (limit, used) => (limit === null ? null : Math.max(limit - used, 0));

  const subjectIds = new Set([...picked, ...counterBySubject.keys()]);
  const practice = [...subjectIds].map((subjectId) => {
    const answered = counterBySubject.get(subjectId)?.practice_questions_answered ?? 0;
    const started = counterBySubject.get(subjectId)?.cbt_mocks_started ?? 0;
    return {
      subject_id: subjectId,
      answered,
      limit: practiceLimit,
      remaining: left(practiceLimit, answered),
      mock: { started, limit: mockLimit, remaining: left(mockLimit, started) },
    };
  });

  const mocksStarted = counters.reduce((sum, c) => sum + c.cbt_mocks_started, 0);
  const pickedDone = picked.filter((id) => mockUsedUp(counterBySubject.get(id))).length;

  return {
    day,
    resets_at: nextResetTime(day),
    plan_tier: user.plan_tier,
    exam_id: examId ? String(examId) : null,
    practice,
    mocks: {
      started: mocksStarted,
      limit: pro ? null : picked.length,
      remaining: pro ? null : picked.length - pickedDone,
    },
  };
}
