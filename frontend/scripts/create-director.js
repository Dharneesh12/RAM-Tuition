// Create a director account, or reset an existing director's password.
//   DATABASE_URL=... node scripts/create-director.js director@example.com "Full Name"
// Prints a one-time temporary password; it must be changed at first sign-in.
import 'dotenv/config';

const [email, name = 'Director'] = process.argv.slice(2);
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/create-director.js <email> ["Full Name"]');
  process.exit(1);
}
const { getDb } = await import('../api/_lib/db.js');
const { hashPassword, generateTempPassword } = await import('../api/_lib/security.js');
const db = await getDb();
const temp = generateTempPassword();
const hash = await hashPassword(temp);
const rows = await db.query('SELECT id, role FROM rtc.users WHERE lower(email) = lower($1)', [email]);
if (rows[0] && rows[0].role !== 'director') {
  console.error('That email belongs to a non-director account.');
  process.exit(1);
}
if (rows[0]) {
  await db.query("UPDATE rtc.users SET password_hash = $1, must_change_password = true, status = 'active' WHERE id = $2", [hash, rows[0].id]);
  await db.query('DELETE FROM rtc.sessions WHERE user_id = $1', [rows[0].id]);
  console.log(`Password reset for ${email}.`);
} else {
  await db.query("INSERT INTO rtc.users (email, password_hash, role, name, must_change_password) VALUES ($1,$2,'director',$3,true)", [email.toLowerCase(), hash, name]);
  console.log(`Director account created for ${email}.`);
}
await db.query("INSERT INTO rtc.audit_log (actor_name, action, entity, details) VALUES ('CLI', 'director.provision', 'user', $1)", [JSON.stringify({ email })]);
console.log(`Temporary password: ${temp}\n(You will be asked to change it at first sign-in.)`);
process.exit(0);
