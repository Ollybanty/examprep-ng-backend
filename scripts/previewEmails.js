// Saves every email as HTML in email-previews/ to check in a browser. Run: npm run preview:emails
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  verificationCodeEmail,
  passwordResetEmail,
  teacherReviewEmail,
  adminInviteEmail,
  newAssignmentEmail,
  reportOutcomeEmail,
} from '../src/services/emailTemplates.js';

const outDir = new URL('../email-previews/', import.meta.url);
mkdirSync(outDir, { recursive: true });

// The last name has HTML in it, to check it shows as plain text
const emails = {
  'verification-code': verificationCodeEmail('Ada Obi', '482913'),
  'password-reset': passwordResetEmail('Ada Obi', '715204'),
  'teacher-approved': teacherReviewEmail('Mrs Bello', 'approved'),
  'teacher-rejected': teacherReviewEmail('Mrs Bello', 'rejected'),
  'admin-invite': adminInviteEmail(
    'Oladele Ogunyemi',
    'http://localhost:3000/accept-invite?token=sample-token',
  ),
  'new-assignment': newAssignmentEmail('<b>Tunde</b>', {
    teacherName: 'Mrs Bello',
    className: 'SS3 Maths',
    title: 'Week 3 algebra',
    questionCount: 20,
    deadline: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
  }),
  'report-resolved': reportOutcomeEmail('Ada Obi', {
    action: 'resolve',
    questionText:
      'A body moves with a uniform velocity of 20 m/s for 5 seconds and then comes to rest. Which of the following is the total distance covered by the body during the motion?',
    resolution: 'The answer key said C. It is now B, and the explanation has been updated.',
  }),
  'report-rejected': reportOutcomeEmail('Ada Obi', {
    action: 'reject',
    questionText: 'What is the SI unit of force?',
    resolution: 'Newton (option A) is the correct answer, so the question stays as it is.',
  }),
};

for (const [name, email] of Object.entries(emails)) {
  writeFileSync(new URL(`${name}.html`, outDir), email.html);
}
console.log(
  `Saved ${Object.keys(emails).length} previews in email-previews/. Open them in a browser.`,
);
