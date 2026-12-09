// to be handled by: Oladele Ogunyemi
import { Subject } from '../../models/index.js';
import { getTodayUsage } from '../../services/quotaService.js';

// GET /api/v1/users/me/usage?exam_id=  (Students)
// One exam: the one asked for, or the student's target exam
export async function getUsage(req, res) {
  const examId = req.query.exam_id ?? req.user.target_exam;
  const usage = await getTodayUsage(req.user, examId);

  const subjects = await Subject.find({ _id: { $in: usage.practice.map((p) => p.subject_id) } })
    .select('name')
    .lean();
  const nameById = new Map(subjects.map((s) => [String(s._id), s.name]));

  const practice = usage.practice
    .map((p) => ({ ...p, subject_name: nameById.get(p.subject_id) ?? null }))
    .sort((a, b) => String(a.subject_name).localeCompare(String(b.subject_name)));

  res.json({ data: { ...usage, practice } });
}
