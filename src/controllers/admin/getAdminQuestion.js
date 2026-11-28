// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { Question, QuestionVersion } from '../../models/index.js';
import { notFound, QUESTION_POPULATE } from '../../services/questionService.js';

// GET /api/v1/admin/questions/:id  (Admin)
// The question plus its versions, newest first
export async function getAdminQuestion(req, res) {
  const question = await Question.findById(req.params.id).populate(QUESTION_POPULATE);
  if (!question) throw notFound();

  const versions = await QuestionVersion.find({ question: question._id })
    .populate('edited_by', 'full_name')
    .sort({ version: -1 })
    .lean();

  res.json({ data: { question, versions } });
}
