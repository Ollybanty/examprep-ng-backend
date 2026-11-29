// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { Question, QuestionReport, User } from '../../models/index.js';
import { AppError } from '../../utils/AppError.js';
import { QUESTION_STATUS, REPORT_STATUS } from '../../utils/constants.js';
import { trySendEmail } from '../../services/emailService.js';
import { reportOutcomeEmail } from '../../services/emailTemplates.js';

const STATUS_FOR = { resolve: REPORT_STATUS.RESOLVED, reject: REPORT_STATUS.REJECTED };

// PATCH /api/v1/admin/reports/:id  (Admin)
// Body: { action: "resolve" | "reject", resolution }
// Closing the last open report puts a flagged question back to published. A draft stays a draft.
export async function resolveReport(req, res) {
  const { action, resolution } = req.body;
  const status = STATUS_FOR[action];

  // Only closes it if still open, so two admins at once can't both close it (and send two emails)
  const report = await QuestionReport.findOneAndUpdate(
    { _id: req.params.id, status: REPORT_STATUS.OPEN },
    { status, resolution, resolved_by: req.user._id, resolved_at: new Date() },
    { returnDocument: 'after' },
  );

  if (!report) {
    if (await QuestionReport.exists({ _id: req.params.id })) {
      throw new AppError(409, 'REPORT_ALREADY_CLOSED', 'This report has already been dealt with');
    }
    throw new AppError(404, 'REPORT_NOT_FOUND', 'This report was not found');
  }

  const otherOpen = await QuestionReport.exists({
    question: report.question,
    status: REPORT_STATUS.OPEN,
  });

  const question = await Question.findById(report.question);
  if (question && !otherOpen && question.status === QUESTION_STATUS.FLAGGED) {
    question.status = QUESTION_STATUS.PUBLISHED;
    // save() runs the model's publish check
    await question.save();
  }

  // The decision is saved even if the email fails
  const reporter = await User.findById(report.reporter).select('full_name email');
  let emailSent = false;
  if (reporter && question) {
    emailSent = await trySendEmail(
      {
        to: reporter.email,
        ...reportOutcomeEmail(reporter.full_name, {
          action,
          questionText: question.stem_text,
          resolution,
        }),
      },
      { label: `report ${status}`, userId: reporter._id },
    );
  }

  await report.populate([
    { path: 'reporter', select: 'full_name email' },
    { path: 'resolved_by', select: 'full_name' },
  ]);

  const done = `Report ${status}`;
  res.json({
    message: emailSent ? done : `${done}, but we couldn't email the student`,
    data: {
      report,
      question_status: question?.status ?? null,
      email_sent: emailSent,
    },
  });
}
