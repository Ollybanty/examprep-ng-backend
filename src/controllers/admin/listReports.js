// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { matchedData } from 'express-validator';
import { QuestionReport } from '../../models/index.js';
import { REPORT_STATUS } from '../../utils/constants.js';
import { getPagination, paginationMeta } from '../../utils/pagination.js';
import { QUESTION_POPULATE } from '../../services/questionService.js';

// Includes the answer and explanation so the admin can judge the report
const QUESTION_FIELDS =
  'exam subject topic year stem_text options correct_option explanation_text status version';

// GET /api/v1/admin/reports?status= &question_id= &page= &limit=  (Admin)
// The review queue. status defaults to open. Open is oldest first, closed is newest closed first.
export async function listReports(req, res) {
  const q = matchedData(req, { locations: ['query'] });
  const { page, limit, skip } = getPagination(q);

  const status = q.status ?? REPORT_STATUS.OPEN;
  const filter = { status };
  if (q.question_id) filter.question = q.question_id;

  const sort = status === REPORT_STATUS.OPEN ? { created_at: 1 } : { resolved_at: -1 };

  const [reports, total] = await Promise.all([
    QuestionReport.find(filter)
      .populate({ path: 'question', select: QUESTION_FIELDS, populate: QUESTION_POPULATE })
      .populate('reporter', 'full_name email')
      .populate('resolved_by', 'full_name')
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
    QuestionReport.countDocuments(filter),
  ]);

  res.json({ data: reports, pagination: paginationMeta({ page, limit }, total) });
}
