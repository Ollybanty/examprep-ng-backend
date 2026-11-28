import { query } from 'express-validator';

// Same names as the session body, so the app can reuse the values
export const listYearsRules = [
  query('exam_id').isMongoId().withMessage('Choose a valid exam'),
  query('subject_id').isMongoId().withMessage('Choose a valid subject'),
  query('topic_id').optional().isMongoId().withMessage('Choose a valid topic'),
];

export const listSubjectsRules = [
  query('exam_id').optional().isMongoId().withMessage('exam_id is not valid'),
];

export const listTopicsRules = [
  query('subject_id')
    .notEmpty()
    .withMessage('subject_id is required')
    .bail()
    .isMongoId()
    .withMessage('subject_id is not valid'),
];
