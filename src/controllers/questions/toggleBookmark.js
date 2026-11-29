// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { Bookmark, Question } from '../../models/index.js';
import { QUESTION_STATUS } from '../../utils/constants.js';
import { notFound } from '../../services/questionService.js';

// POST /api/v1/questions/:id/bookmark  (Students)
// Saves or unsaves. The reply says which: { bookmarked: true | false }
export async function toggleBookmark(req, res) {
  const user = req.user._id;
  const question = req.params.id;

  // Remove first, so a bookmark on a since unpublished question can still be removed
  const removed = await Bookmark.findOneAndDelete({ user, question });
  if (removed) {
    return res.json({ message: 'Bookmark removed', data: { bookmarked: false } });
  }

  if (!(await Question.exists({ _id: question, status: QUESTION_STATUS.PUBLISHED }))) {
    throw notFound();
  }

  try {
    await Bookmark.create({ user, question });
  } catch (err) {
    // A double tap already saved it
    if (err.code !== 11000) throw err;
  }

  res.status(201).json({ message: 'Question bookmarked', data: { bookmarked: true } });
}
