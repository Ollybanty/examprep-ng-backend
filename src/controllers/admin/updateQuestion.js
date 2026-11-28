// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { matchedData } from 'express-validator';
import { Question, QuestionVersion } from '../../models/index.js';
import { AppError } from '../../utils/AppError.js';
import {
  checkQuestionRefs,
  CONTENT_FIELDS,
  contentSnapshot,
  notFound,
  QUESTION_POPULATE,
} from '../../services/questionService.js';

// The body uses *_id names, the model doesn't
const BODY_TO_FIELD = { topic_id: 'topic', exam_id: 'exam', subject_id: 'subject' };

// Ids compared as text and options as JSON, so equal values don't count as changes
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const plain = (value) =>
  Array.isArray(value)
    ? value.map(({ label, text }) => ({ label, text }))
    : (value?.toString?.() ?? value);

// PATCH /api/v1/admin/questions/:id  (Admin)
// Once a question has been published, content changes save the old content as a version
// first, because students' answers point at the version they saw. Status doesn't change here.
export async function updateQuestion(req, res) {
  const data = matchedData(req, { locations: ['body'] });
  const { reason, ...fields } = data;
  if (Object.keys(fields).length === 0) {
    throw new AppError(400, 'NOTHING_TO_UPDATE', 'Send at least one field to change');
  }

  const question = await Question.findById(req.params.id);
  if (!question) throw notFound();

  const publishedBefore = Boolean(question.first_published_at);

  // It would change what past answers were about. Make a new question instead.
  const moving =
    (fields.exam_id && fields.exam_id !== question.exam.toString()) ||
    (fields.subject_id && fields.subject_id !== question.subject.toString());
  if (moving && publishedBefore) {
    throw new AppError(
      409,
      'QUESTION_ALREADY_PUBLISHED',
      'A question that has been published cannot move to another exam or subject. Create a new question instead',
    );
  }

  await checkQuestionRefs({
    examId: fields.exam_id ?? question.exam,
    subjectId: fields.subject_id ?? question.subject,
    topicId: 'topic_id' in fields ? fields.topic_id : question.topic,
  });

  // Before any change, so the version holds the old content
  const before = contentSnapshot(question);

  let contentChanged = false;
  for (const [key, value] of Object.entries(fields)) {
    const field = BODY_TO_FIELD[key] ?? key;
    if (sameValue(plain(question[field]), plain(value))) continue;
    question.set(field, value);
    if (CONTENT_FIELDS.includes(field)) contentChanged = true;
  }

  if (!question.isModified()) {
    await question.populate(QUESTION_POPULATE);
    return res.json({ message: 'Nothing changed', data: { question } });
  }

  // Validate first, so a failed edit writes no version
  await question.validate();

  if (contentChanged && publishedBefore) {
    // The unique (question, version) index makes a second simultaneous save a 409
    await QuestionVersion.create({
      question: question._id,
      version: question.version,
      snapshot: before,
      edited_by: req.user._id,
      reason: reason ?? '',
    });
    question.version += 1;
  }

  await question.save();
  await question.populate(QUESTION_POPULATE);

  res.json({ message: 'Question updated', data: { question } });
}
