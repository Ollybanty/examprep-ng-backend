// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { matchedData } from 'express-validator';
import { Bookmark, Question } from '../../models/index.js';
import { QUESTION_STATUS } from '../../utils/constants.js';
import { getPagination, paginationMeta } from '../../utils/pagination.js';
import { QUESTION_POPULATE, STUDENT_QUESTION_FIELDS } from '../../services/questionService.js';

// GET /api/v1/questions?exam_id= &subject_id= &topic_id= &year= &page= &limit=  (Students)
// Published questions without answers or explanations, each with is_bookmarked
export async function listQuestions(req, res) {
  const q = matchedData(req, { locations: ['query'] });
  const { page, limit, skip } = getPagination(q);

  const filter = { status: QUESTION_STATUS.PUBLISHED };
  if (q.exam_id) filter.exam = q.exam_id;
  if (q.subject_id) filter.subject = q.subject_id;
  if (q.topic_id) filter.topic = q.topic_id;
  if (q.year) filter.year = q.year;

  const [questions, total] = await Promise.all([
    Question.find(filter)
      .select(STUDENT_QUESTION_FIELDS)
      .populate(QUESTION_POPULATE)
      .sort({ created_at: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Question.countDocuments(filter),
  ]);

  // One query for the whole page
  const bookmarked = await Bookmark.find({
    user: req.user._id,
    question: { $in: questions.map((question) => question._id) },
  }).distinct('question');
  const bookmarkedIds = new Set(bookmarked.map(String));

  const data = questions.map((question) => ({
    ...question,
    is_bookmarked: bookmarkedIds.has(String(question._id)),
  }));

  res.json({ data, pagination: paginationMeta({ page, limit }, total) });
}
