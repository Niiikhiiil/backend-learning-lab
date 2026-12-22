import cron from 'node-cron';
import { db, transaction } from '../../database/sqlite.ts';
export function cleanupExpired() {
  return transaction(() => {
    const now = Date.now();
    const sessions = db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now).changes;
    const tokens = db.prepare('DELETE FROM tokens WHERE expires_at<=?').run(now).changes;
    const families = db.prepare('DELETE FROM jwt_families WHERE expires_at<=?').run(now).changes;
    db.prepare('DELETE FROM email_challenges WHERE expires_at<=?').run(now);
    db.prepare('DELETE FROM oauth_states WHERE expires_at<=?').run(now);
    db.prepare('DELETE FROM api_keys WHERE expires_at<=?').run(now);
    return { sessions: Number(sessions), tokens: Number(tokens), families: Number(families) };
  });
}
export function startCron() {
  return cron.schedule('*/5 * * * *', () => {
    try {
      console.log('Expired auth records cleaned', cleanupExpired());
    } catch (error) {
      console.error('Cleanup failed', error);
    }
  });
}
