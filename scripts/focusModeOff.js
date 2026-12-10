// to be handled by: Oladele Ogunyemi
// Turns Focus Mode off for every account that has it on. New accounts start with it off,
// but accounts made before that change were saved with it on without the student choosing.
// Run it once after the change goes live. Students can turn it back on in Focus Mode or Settings.
//   npm run focus-mode:off [-- --dry-run]
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/index.js';

const { values: args } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });

async function focusModeOff() {
  await connectDB();

  const filter = { focus_mode_enabled: true };
  const count = await User.countDocuments(filter);

  if (args['dry-run']) {
    console.log(`Would turn Focus Mode off for ${count} accounts.`);
  } else {
    const res = await User.updateMany(filter, { $set: { focus_mode_enabled: false } });
    console.log(`Turned Focus Mode off for ${res.modifiedCount} accounts.`);
  }
  await mongoose.disconnect();
}

focusModeOff().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
