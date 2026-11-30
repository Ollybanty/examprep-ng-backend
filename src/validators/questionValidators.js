import { body, query } from 'express-validator';
import {
  OPTION_LABELS,
  QUESTION_SOURCES,
  QUESTION_STATUS,
  REPORT_STATUS,
} from '../utils/constants.js';
import { idParamRule, paginationRules } from './commonValidators.js';

// status and source aren't in the create or edit rules, so matchedData drops them.
// Status only changes through PATCH /admin/questions/:id/status.

const currentYear = () => new Date().getFullYear();

// [{ label: 'A', text: '...' }, ...], checked here for one clear 400
const optionsRule = (field) =>
  field
    .isArray({ min: 2, max: OPTION_LABELS.length })
    .withMessage(`options must be a list of 2 to ${OPTION_LABELS.length} choices`)
    .bail()
    .custom((options) => {
      const labels = [];
      for (const option of options) {
        const label = String(option?.label ?? '').toUpperCase();
        const text = typeof option?.text === 'string' ? option.text.trim() : '';
        if (!OPTION_LABELS.includes(label)) {
          throw new Error(`Each option needs a label: ${OPTION_LABELS.join(', ')}`);
        }
        if (!text) throw new Error(`Option ${label} needs some text`);
        if (text.length > 500) throw new Error(`Option ${label} must be at most 500 characters`);
        labels.push(label);
      }
      if (new Set(labels).size !== labels.length)
        throw new Error('Each option label must be different');
      return true;
    })
    // Keeps only label and text
    .customSanitizer((options) =>
      options.map(({ label, text }) => ({ label: String(label).toUpperCase(), text: text.trim() })),
    );

// Required on create, optional on edit
const contentRules = ({ required }) => {
  const maybe = (chain) => (required ? chain : chain.optional());
  return [
    maybe(body('exam_id')).isMongoId().withMessage('Choose a valid exam'),
    maybe(body('subject_id')).isMongoId().withMessage('Choose a valid subject'),
    // null clears it. Publishing still needs one.
    body('topic_id').optional({ values: 'null' }).isMongoId().withMessage('Choose a valid topic'),
    body('year')
      .optional({ values: 'null' })
      .isInt({ min: 1970, max: currentYear() })
      .withMessage(`year must be between 1970 and ${currentYear()}`)
      .toInt(),
    maybe(body('stem_text'))
      .isString()
      .trim()
      .notEmpty()
      .withMessage('The question text is required')
      .bail()
      .isLength({ max: 2000 })
      .withMessage('The question text must be at most 2000 characters'),
    optionsRule(maybe(body('options'))),
    maybe(body('correct_option'))
      .isString()
      .toUpperCase()
      .isIn(OPTION_LABELS)
      .withMessage(`correct_option must be one of ${OPTION_LABELS.join(', ')}`),
    // Optional on drafts, the model requires it to publish
    body('explanation_text')
      .optional()
      .isString()
      .trim()
      .isLength({ max: 5000 })
      .withMessage('The explanation must be at most 5000 characters'),
  ];
};

export const createQuestionRules = contentRules({ required: true });

export const updateQuestionRules = [
  idParamRule,
  ...contentRules({ required: false }),
  body('reason')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 300 })
    .withMessage('reason must be at most 300 characters'),
];

// Flagged isn't here: only a student report flags a question
export const changeQuestionStatusRules = [
  idParamRule,
  body('status')
    .isIn([QUESTION_STATUS.DRAFT, QUESTION_STATUS.REVIEWED, QUESTION_STATUS.PUBLISHED])
    .withMessage('status must be "draft", "reviewed" or "published"'),
];

export const listAdminQuestionsRules = [
  query('status')
    .optional()
    .isIn(Object.values(QUESTION_STATUS))
    .withMessage('status is not valid'),
  query('source')
    .optional()
    .isIn(Object.values(QUESTION_SOURCES))
    .withMessage('source is not valid'),
  query('exam_id').optional().isMongoId().withMessage('exam_id is not valid'),
  query('subject_id').optional().isMongoId().withMessage('subject_id is not valid'),
  query('topic_id').optional().isMongoId().withMessage('topic_id is not valid'),
  query('year').optional().isInt({ min: 1970, max: 2100 }).withMessage('year is not valid').toInt(),
  query('search')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 100 })
    .withMessage('search must be at most 100 characters'),
  ...paginationRules,
];

export const getAdminQuestionRules = [idParamRule];

export const draftExplanationRules = [idParamRule];

// Students get at most 50 a page
const STUDENT_PAGE_MAX = 50;
const studentPaginationRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be 1 or more').toInt(),
  query('limit')
    .optional()
    .isInt({ min: 1, max: STUDENT_PAGE_MAX })
    .withMessage(`limit must be between 1 and ${STUDENT_PAGE_MAX}`)
    .toInt(),
];

export const listQuestionsRules = [
  query('exam_id').optional().isMongoId().withMessage('exam_id is not valid'),
  query('subject_id').optional().isMongoId().withMessage('subject_id is not valid'),
  query('topic_id').optional().isMongoId().withMessage('topic_id is not valid'),
  query('year').optional().isInt({ min: 1970, max: 2100 }).withMessage('year is not valid').toInt(),
  ...studentPaginationRules,
];

export const toggleBookmarkRules = [idParamRule];

export const listBookmarksRules = [
  query('subject_id').optional().isMongoId().withMessage('subject_id is not valid'),
  ...studentPaginationRules,
];

// ---- Reports ----

export const reportQuestionRules = [
  idParamRule,
  body('reason')
    .isString()
    .withMessage('reason is required')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('Tell us what is wrong with this question')
    .isLength({ max: 1000 })
    .withMessage('reason must be at most 1000 characters'),
];

export const listReportsRules = [
  query('status')
    .optional()
    .isIn(Object.values(REPORT_STATUS))
    .withMessage('status must be "open", "resolved" or "rejected"'),
  query('question_id').optional().isMongoId().withMessage('question_id is not valid'),
  ...paginationRules,
];

// resolution is required because it goes into the email to the student
export const resolveReportRules = [
  idParamRule,
  body('action').isIn(['resolve', 'reject']).withMessage('action must be "resolve" or "reject"'),
  body('resolution')
    .isString()
    .withMessage('resolution is required')
    .bail()
    .trim()
    .notEmpty()
    .withMessage('Add a short note on what was done')
    .isLength({ max: 1000 })
    .withMessage('resolution must be at most 1000 characters'),
];
