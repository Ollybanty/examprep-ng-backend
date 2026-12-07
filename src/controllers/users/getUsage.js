// to be handled by: Oladele Ogunyemi
import { Subject } from '../../models/index.js';
import { getTodayUsage } from '../../services/quotaService.js';

// GET /api/v1/users/me/usage  (Students)
export async function getUsage(req, res) {
  const usage = await getTodayUsage(req.user);

  const subjects = await Subject.find({ _id: { $in: usage.practice.map((p) => p.subject_id) } })
    .select('name')
    .lean();
  const nameById = new Map(subjects.map((s) => [String(s._id), s.name]));

  const practice = usage.practice
    .map((p) => ({ ...p, subject_name: nameById.get(p.subject_id) ?? null }))
    .sort((a, b) => String(a.subject_name).localeCompare(String(b.subject_name)));

  res.json({ data: { ...usage, practice } });
}
