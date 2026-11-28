// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { matchedData } from 'express-validator';
import { Question } from '../../models/index.js';
import { QUESTION_SOURCES, QUESTION_STATUS } from '../../utils/constants.js';
import { checkQuestionRefs, QUESTION_POPULATE } from '../../services/questionService.js';

// POST /api/v1/admin/questions  (Admin)
// Always a draft. Publishing is a separate, reviewed step (PRD 5).
export async function createQuestion(req, res) {
  // Only validated fields, so a status or source in the body is ignored
  const data = matchedData(req, { locations: ['body'] });

  await checkQuestionRefs({
    examId: data.exam_id,
    subjectId: data.subject_id,
    topicId: data.topic_id,
  });

  const question = new Question({
    exam: data.exam_id,
    subject: data.subject_id,
    topic: data.topic_id ?? null,
    year: data.year ?? null,
    stem_text: data.stem_text,
    options: data.options,
    correct_option: data.correct_option,
    explanation_text: data.explanation_text ?? '',
    status: QUESTION_STATUS.DRAFT,
    source: QUESTION_SOURCES.MANUAL,
    created_by: req.user._id,
  });
  await question.save();
  await question.populate(QUESTION_POPULATE);

  res.status(201).json({ message: 'Question saved as a draft', data: { question } });
}
