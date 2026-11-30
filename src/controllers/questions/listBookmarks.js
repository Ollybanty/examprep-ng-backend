// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import mongoose from 'mongoose';
import { matchedData } from 'express-validator';
import { Bookmark } from '../../models/index.js';
import { QUESTION_POPULATE } from '../../services/questionService.js';
import { QUESTION_STATUS } from '../../utils/constants.js';
import { getPagination, paginationMeta } from '../../utils/pagination.js';

const { ObjectId } = mongoose.Types;

// Aggregate rows are plain objects, so populate needs the model names
const MODEL = { exam: 'Exam', subject: 'Subject', topic: 'Topic' };

// GET /api/v1/bookmarks?subject_id= &page= &limit=  (Students)
// Saved questions, newest first, without answers. Only published questions are shown.
// An aggregate so unpublished questions are filtered out before paging and the totals stay right.
export async function listBookmarks(req, res) {
  const q = matchedData(req, { locations: ['query'] });
  const { page, limit, skip } = getPagination(q);

  const questionMatch = { 'question.status': QUESTION_STATUS.PUBLISHED };
  if (q.subject_id) questionMatch['question.subject'] = new ObjectId(q.subject_id);

  const [result] = await Bookmark.aggregate([
    { $match: { user: req.user._id } },
    {
      $lookup: {
        from: 'questions',
        localField: 'question',
        foreignField: '_id',
        as: 'question',
      },
    },
    { $unwind: '$question' },
    { $match: questionMatch },
    {
      $facet: {
        data: [
          { $sort: { created_at: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              _id: 0,
              bookmarked_at: '$created_at',
              question: {
                _id: '$question._id',
                exam: '$question.exam',
                subject: '$question.subject',
                topic: '$question.topic',
                year: '$question.year',
                stem_text: '$question.stem_text',
                options: '$question.options',
              },
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ]);

  await Bookmark.populate(
    result.data,
    QUESTION_POPULATE.map((p) => ({ ...p, path: `question.${p.path}`, model: MODEL[p.path] })),
  );

  res.json({
    data: result.data,
    pagination: paginationMeta({ page, limit }, result.total[0]?.count ?? 0),
  });
}
