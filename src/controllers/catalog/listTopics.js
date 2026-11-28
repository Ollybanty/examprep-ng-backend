// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { matchedData } from 'express-validator';
import { Topic } from '../../models/index.js';

// GET /api/v1/topics?subject_id=...  (Logged in)
// An unknown subject gives [] rather than an error, like GET /years
export async function listTopics(req, res) {
  const { subject_id } = matchedData(req, { locations: ['query'] });

  const topics = await Topic.find({ subject: subject_id, is_active: true })
    .select('name subject')
    .sort({ name: 1 });

  res.json({ data: topics });
}
