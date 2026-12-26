import { openDatabase } from './db.ts';
import { seedDemoOwnerIfEmpty } from './seed.ts';
import { createApp } from './app.ts';
import { processDueReminders } from './scheduler.ts';

const PORT = Number(process.env.PORT ?? 3001);
const db = openDatabase();
seedDemoOwnerIfEmpty(db);

const app = createApp(db);

// Run reminder scheduler every 60 seconds (SRS-065)
const schedulerTimer = setInterval(() => {
  try {
    processDueReminders(db);
  } catch (err) {
    console.error('Scheduler tick failed:', err instanceof Error ? err.message : 'unknown');
  }
}, 60_000);
schedulerTimer.unref();

app.listen(PORT, () => {
  console.log(`Digital Khata server listening on http://localhost:${PORT}`);
});
