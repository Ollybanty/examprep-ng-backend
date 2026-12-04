// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { Question, QuestionReport } from '../../models/index.js';
import { AppError } from '../../utils/AppError.js';
import { QUESTION_STATUS, RULES } from '../../utils/constants.js';
import { notFound } from '../../services/questionService.js';

const { PUBLISHED, FLAGGED } = QUESTION_STATUS;

// POST /api/v1/questions/:id/report  (Students)
// Body: { reason }
// Flags the question, which keeps it out of anything new until an admin deals with it.
// Sessions already in progress keep it.
export async function reportQuestion(req, res) {
  const { reason } = req.body;
  const reporter = req.user._id;

  // A report flags the question straight away (PRD), so cap how many one student can make.
  // Counted from the database, so it still holds after a server restart.
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recent = await QuestionReport.countDocuments({ reporter, created_at: { $gte: dayAgo } });
  if (recent >= RULES.REPORTS_PER_DAY) {
    throw new AppError(
      429,
      'TOO_MANY_REPORTS',
      `You can report up to ${RULES.REPORTS_PER_DAY} questions a day. Kindly try again tomorrow`,
    );
  }

  // Already flagged is fine: several students may spot the same mistake
  const question = await Question.findOne({
    _id: req.params.id,
    status: { $in: [PUBLISHED, FLAGGED] },
  }).select('_id');
  if (!question) throw notFound();

  let report;
  try {
    report = await QuestionReport.create({ question: question._id, reporter, reason });
  } catch (err) {
    // The unique index on open reports: this student already has one here
    if (err.code === 11000) {
      throw new AppError(
        409,
        'ALREADY_REPORTED',
        "You've already reported this question. We'll email you when an admin has looked at it.",
      );
    }
    throw err;
  }

  // One step on the database, so it can't overwrite an admin's change made at the same time
  await Question.updateOne({ _id: question._id, status: PUBLISHED }, { status: FLAGGED });

  res.status(201).json({
    message: "Thanks for reporting this. We'll email you when an admin has looked at it.",
    data: {
      report: {
        _id: report._id,
        question: report.question,
        reason: report.reason,
        status: report.status,
        created_at: report.created_at,
      },
    },
  });
}
