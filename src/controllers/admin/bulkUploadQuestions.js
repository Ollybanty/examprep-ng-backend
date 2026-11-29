// to be handled by: Taiwo Ganiyu (finished with Oladele Ogunyemi)
import { Question } from '../../models/index.js';
import { QUESTION_SOURCES, QUESTION_STATUS } from '../../utils/constants.js';
import {
  buildCatalogLookup,
  checkRow,
  duplicateKey,
  readQuestionsCsv,
} from '../../services/questionImportService.js';

// POST /api/v1/admin/questions/bulk-csv  (Admin)
// Form data: file = a .csv like templates/questions-template.csv (max 500 rows, 2 MB)
// Good rows are saved as drafts, bad rows and duplicates are listed. Row numbers match the
// spreadsheet (the header is row 1).
export async function bulkUploadQuestions(req, res) {
  const rows = readQuestionsCsv(req.file.buffer);
  const lookup = await buildCatalogLookup();

  const errors = [];
  const valid = []; // { row, question }
  const seenInFile = new Map(); // duplicate key: the row it first appeared on

  rows.forEach((cells, index) => {
    const row = index + 2;
    const { problems, question } = checkRow(cells, lookup);
    if (problems) {
      for (const message of problems) errors.push({ row, message });
      return;
    }

    const dupKey = duplicateKey(question);
    if (seenInFile.has(dupKey)) {
      errors.push({ row, message: `same question as row ${seenInFile.get(dupKey)}` });
      return;
    }
    seenInFile.set(dupKey, row);
    valid.push({ row, question });
  });

  // Questions already in the bank, in one query. The collation ignores case.
  if (valid.length) {
    const groups = new Map(); // "exam|subject": { exam, subject, stems }
    for (const { question } of valid) {
      const groupKey = `${question.exam}|${question.subject}`;
      if (!groups.has(groupKey)) {
        groups.set(groupKey, { exam: question.exam, subject: question.subject, stems: [] });
      }
      groups.get(groupKey).stems.push(question.stem_text);
    }

    const existing = await Question.find({
      $or: [...groups.values()].map(({ exam, subject, stems }) => ({
        exam,
        subject,
        stem_text: { $in: stems },
      })),
    })
      .select('exam subject stem_text')
      .collation({ locale: 'en', strength: 2 })
      .lean();
    const inBank = new Set(existing.map(duplicateKey));

    for (let i = valid.length - 1; i >= 0; i--) {
      if (inBank.has(duplicateKey(valid[i].question))) {
        errors.push({ row: valid[i].row, message: 'this question is already in the bank' });
        valid.splice(i, 1);
      }
    }
  }

  // insertMany still runs the model's checks
  if (valid.length) {
    await Question.insertMany(
      valid.map(({ question }) => ({
        ...question,
        status: QUESTION_STATUS.DRAFT,
        source: QUESTION_SOURCES.CSV,
        created_by: req.user._id,
      })),
    );
  }

  errors.sort((a, b) => a.row - b.row);
  const failed = new Set(errors.map((error) => error.row)).size;
  const imported = valid.length;

  const plural = imported === 1 ? '' : 's';
  let message = `Imported ${imported} question${plural} as draft${plural}`;
  if (failed) message += `. ${failed} row${failed === 1 ? ' was' : 's were'} skipped, see errors`;

  res.status(imported ? 201 : 200).json({ message, data: { imported, failed, errors } });
}
