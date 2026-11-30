import { Exam, Subject, Topic } from '../models/index.js';
import { AppError } from '../utils/AppError.js';

// What a student sees and is marked on, so what a version snapshot keeps
export const CONTENT_FIELDS = [
  'stem_text',
  'options',
  'correct_option',
  'explanation_text',
  'topic',
  'year',
];

// The exam is active, the subject is offered for it, and the topic belongs to the subject
export async function checkQuestionRefs({ examId, subjectId, topicId }) {
  const exam = await Exam.findOne({ _id: examId, is_active: true });
  if (!exam) throw new AppError(404, 'EXAM_NOT_FOUND', 'This exam was not found');

  const subject = await Subject.findOne({ _id: subjectId, exams: exam._id, is_active: true });
  if (!subject) {
    throw new AppError(404, 'SUBJECT_NOT_FOUND', `This subject is not offered for ${exam.name}`);
  }

  if (topicId && !(await Topic.exists({ _id: topicId, subject: subject._id }))) {
    throw new AppError(400, 'INVALID_TOPIC', `This topic is not part of ${subject.name}`);
  }
}

// Plain copies, so later edits to the question can't change the snapshot
export function contentSnapshot(question) {
  return {
    stem_text: question.stem_text,
    options: question.options.map(({ label, text }) => ({ label, text })),
    correct_option: question.correct_option,
    explanation_text: question.explanation_text,
    topic: question.topic,
    year: question.year,
  };
}

// Names for the admin panel
export const QUESTION_POPULATE = [
  { path: 'exam', select: 'name code' },
  { path: 'subject', select: 'name code' },
  { path: 'topic', select: 'name' },
];

export const notFound = () =>
  new AppError(404, 'QUESTION_NOT_FOUND', 'This question was not found');

// What a student may see before answering. A whitelist, so new fields stay hidden by default
export const STUDENT_QUESTION_FIELDS = 'exam subject topic year stem_text options';
