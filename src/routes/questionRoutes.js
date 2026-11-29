import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ROLES } from '../utils/constants.js';
import { validate } from '../middleware/validate.js';
import {
  listQuestionsRules,
  toggleBookmarkRules,
  listBookmarksRules,
  reportQuestionRules,
} from '../validators/questionValidators.js';
import { listQuestions } from '../controllers/questions/listQuestions.js';
import { toggleBookmark } from '../controllers/questions/toggleBookmark.js';
import { listBookmarks } from '../controllers/questions/listBookmarks.js';
import { reportQuestion } from '../controllers/questions/reportQuestion.js';

const router = Router();

const student = [requireAuth, requireRole(ROLES.STUDENT)];

router.get('/questions', ...student, listQuestionsRules, validate, listQuestions);
router.post('/questions/:id/bookmark', ...student, toggleBookmarkRules, validate, toggleBookmark);
router.get('/bookmarks', ...student, listBookmarksRules, validate, listBookmarks);
router.post('/questions/:id/report', ...student, reportQuestionRules, validate, reportQuestion);

export default router;
