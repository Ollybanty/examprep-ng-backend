// to be handled by: Oladele Ogunyemi
import { UsageCounter } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { PLAN_TIERS, RULES } from '../utils/constants.js';

// Free plan: 50 practice questions a day in each subject, and 1 CBT mock a day in total.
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
const CBT_LIMIT_MESSAGE = `Free plan: ${RULES.FREE_CBT_PER_DAY} CBT mock a day. Come back tomorrow or upgrade to Pro for unlimited mocks`;

const quotaError = (message) => new AppError(403, 'QUOTA_EXCEEDED', message);

const practiceKey = (user, subjectId) => ({ user: user._id, day: getDayKey(), subject: subjectId });
const mockKey = (user) => ({ user: user._id, day: getDayKey(), subject: null });

// Infinity for Pro. startSession uses this to shorten a session when few questions are left.
export async function getPracticeRemaining(user, subjectId) {
  if (isPro(user)) return Infinity;

  const counter = await UsageCounter.findOne(practiceKey(user, subjectId));
  const used = counter?.practice_questions_answered ?? 0;
  return Math.max(RULES.FREE_PRACTICE_PER_SUBJECT_PER_DAY - used, 0);
}

export async function checkPracticeQuota(user, subjectId) {
  if ((await getPracticeRemaining(user, subjectId)) === 0) throw quotaError(PRACTICE_LIMIT_MESSAGE);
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
export async function usePracticeQuestion(user, subjectId) {
  const key = practiceKey(user, subjectId);
  if (isPro(user)) return increment(key, 'practice_questions_answered');

  const added = await incrementIfUnder(
    key,
    'practice_questions_answered',
    RULES.FREE_PRACTICE_PER_SUBJECT_PER_DAY,
  );
  if (!added) throw quotaError(PRACTICE_LIMIT_MESSAGE);
}

export async function useCbtQuota(user) {
  if (isPro(user)) return increment(mockKey(user), 'cbt_mocks_started');

  const added = await incrementIfUnder(mockKey(user), 'cbt_mocks_started', RULES.FREE_CBT_PER_DAY);
  if (!added) throw quotaError(CBT_LIMIT_MESSAGE);
}

// Every chosen subject, plus any other practised today. Limits are null for Pro.
export async function getTodayUsage(user) {
  const day = getDayKey();
  const pro = isPro(user);
  const counters = await UsageCounter.find({ user: user._id, day }).lean();

  const answeredBySubject = new Map();
  let mocksStarted = 0;
  for (const counter of counters) {
    if (counter.subject) {
      answeredBySubject.set(String(counter.subject), counter.practice_questions_answered);
    } else {
      mocksStarted = counter.cbt_mocks_started;
    }
  }

  const subjectIds = new Set([
    ...(user.selected_subjects ?? []).map(String),
    ...answeredBySubject.keys(),
  ]);

  const practiceLimit = pro ? null : RULES.FREE_PRACTICE_PER_SUBJECT_PER_DAY;
  const mockLimit = pro ? null : RULES.FREE_CBT_PER_DAY;
  const left = (limit, used) => (limit === null ? null : Math.max(limit - used, 0));

  return {
    day,
    resets_at: nextResetTime(day),
    plan_tier: user.plan_tier,
    practice: [...subjectIds].map((subjectId) => {
      const answered = answeredBySubject.get(subjectId) ?? 0;
      return {
        subject_id: subjectId,
        answered,
        limit: practiceLimit,
        remaining: left(practiceLimit, answered),
      };
    }),
    mocks: { started: mocksStarted, limit: mockLimit, remaining: left(mockLimit, mocksStarted) },
  };
}
