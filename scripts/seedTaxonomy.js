// Creates or updates the exams, subjects and topics. Safe to re-run.
import mongoose from 'mongoose';
import '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Exam, Subject, Topic } from '../src/models/index.js';
import { EXAMS, SUBJECTS } from '../data/taxonomy.js';

async function seedTaxonomy() {
  await connectDB();

  const examIds = [];
  for (const exam of EXAMS) {
    const doc = await Exam.findOneAndUpdate({ code: exam.code }, exam, {
      upsert: true,
      returnDocument: 'after',
      runValidators: true,
    });
    examIds.push(doc._id);
  }
  console.log(`Exams: ${EXAMS.map((e) => e.code).join(', ')}`);

  // All 6 MVP subjects are offered by both JAMB and WAEC
  let topicCount = 0;
  for (const [code, { name, topics }] of Object.entries(SUBJECTS)) {
    const subject = await Subject.findOneAndUpdate(
      { code },
      { code, name, exams: examIds },
      { upsert: true, returnDocument: 'after', runValidators: true },
    );
    for (const topicName of topics) {
      await Topic.updateOne(
        { subject: subject._id, name: topicName },
        { $setOnInsert: { subject: subject._id, name: topicName } },
        { upsert: true },
      );
      topicCount += 1;
    }
  }
  console.log(`Subjects: ${Object.keys(SUBJECTS).length}, topics: ${topicCount}`);

  await mongoose.disconnect();
}

seedTaxonomy().catch((err) => {
  console.error(err);
  process.exit(1);
});
