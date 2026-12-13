/**
 * Netlify Scheduled Function (Mondays ~9am Sydney, see netlify.toml): emails the weekly analytics report.
 * Required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, ALERT_EMAIL_TO
 */
const { buildWeeklyReport } = require('./_lib/report');
const { sendEmail } = require('./_lib/email');
const { withObs } = require('./_lib/obs');

async function run() {
  const { id } = await sendEmail(await buildWeeklyReport());
  console.log(JSON.stringify({ level: 'info', fn: 'weekly-report', sent: id }));
  return { statusCode: 200, body: '' };
}

exports.handler = withObs('weekly-report', run);
