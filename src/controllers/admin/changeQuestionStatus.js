// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { Question } from '../../models/index.js';
import { AppError } from '../../utils/AppError.js';
import { QUESTION_STATUS } from '../../utils/constants.js';
import { notFound, QUESTION_POPULATE } from '../../services/questionService.js';

const { DRAFT, REVIEWED, PUBLISHED, FLAGGED } = QUESTION_STATUS;

// No draft to published: every question is reviewed first (PRD 5)
const ALLOWED = {
  [DRAFT]: [REVIEWED],
  [REVIEWED]: [PUBLISHED, DRAFT],
  [PUBLISHED]: [DRAFT],
  [FLAGGED]: [PUBLISHED, DRAFT],
};

// PATCH /api/v1/admin/questions/:id/status  (Admin)
// Body: { status: "draft" | "reviewed" | "published" }
export async function changeQuestionStatus(req, res) {
  const { status } = req.body;

  const question = await Question.findById(req.params.id);
  if (!question) throw notFound();

  if (question.status === status) {
    throw new AppError(409, 'NO_CHANGE', `This question is already ${status}`);
  }
  if (!ALLOWED[question.status].includes(status)) {
    throw new AppError(
      409,
      'INVALID_STATUS_CHANGE',
      `A ${question.status} question can only be moved to: ${ALLOWED[question.status].join(', ')}`,
    );
  }

  question.status = status;
  if (status === PUBLISHED && !question.first_published_at) {
    question.first_published_at = new Date();
  }

  // The model refuses to publish without an explanation and a topic
  await question.save();
  await question.populate(QUESTION_POPULATE);

  res.json({ message: `Question ${status}`, data: { question } });
}
