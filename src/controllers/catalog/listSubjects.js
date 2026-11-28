// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { matchedData } from 'express-validator';
import { Subject } from '../../models/index.js';

// GET /api/v1/subjects?exam_id=...  (Logged in)
export async function listSubjects(req, res) {
  const { exam_id } = matchedData(req, { locations: ['query'] });

  const filter = { is_active: true };
  // Matches subjects whose exams list contains it
  if (exam_id) filter.exams = exam_id;

  const subjects = await Subject.find(filter)
    .select('name code exams')
    .populate('exams', 'name code')
    .sort({ name: 1 });

  res.json({ data: subjects });
}
