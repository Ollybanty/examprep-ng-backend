// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { matchedData } from 'express-validator';
import { Question } from '../../models/index.js';
import { getPagination, paginationMeta } from '../../utils/pagination.js';
import { QUESTION_POPULATE } from '../../services/questionService.js';

// Treats the search as plain text, so characters like . and * can't match everything
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/v1/admin/questions  (Admin)
// Any status, newest first, with answers. source=aloc&status=draft is the import review queue.
export async function listAdminQuestions(req, res) {
  const q = matchedData(req, { locations: ['query'] });
  const { page, limit, skip } = getPagination(q);

  const filter = {};
  if (q.status) filter.status = q.status;
  if (q.source) filter.source = q.source;
  if (q.exam_id) filter.exam = q.exam_id;
  if (q.subject_id) filter.subject = q.subject_id;
  if (q.topic_id) filter.topic = q.topic_id;
  if (q.year) filter.year = q.year;
  if (q.search) filter.stem_text = new RegExp(escapeRegex(q.search), 'i');

  const [questions, total] = await Promise.all([
    Question.find(filter)
      .populate(QUESTION_POPULATE)
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(limit),
    Question.countDocuments(filter),
  ]);

  res.json({ data: questions, pagination: paginationMeta({ page, limit }, total) });
}
