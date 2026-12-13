/**
 * Netlify Scheduled Function (every 5 min, see netlify.toml): evaluates alert rules and emails
 * on changes (firing / resolved, plus a daily reminder while still firing).
 *
 * Required env vars: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY, ALERT_EMAIL_TO
 * State is saved only after the email is sent, so a failed send retries on the next run.
 */
const { rpc, selectAll, insert } = require('./_lib/supabase');
const { evaluate, alertEmail } = require('./_lib/alerts');
const { sendEmail } = require('./_lib/email');
const { withObs } = require('./_lib/obs');

async function run() {
  const [signals, prev] = await Promise.all([rpc('obs_alert_signals', {}), selectAll('alerts')]);
  const result = evaluate(signals, prev);
  const email = alertEmail(result);
  if (email) {
    await sendEmail(email);
    if (!(await insert('alerts', result.updates, { upsert: true }))) {
      console.error(JSON.stringify({ level: 'error', fn: 'alert-eval', msg: 'alert state not saved; the same email will repeat next run' }));
    }
  }
  console.log(JSON.stringify({ level: email ? 'warn' : 'info', fn: 'alert-eval', fired: result.fired.map((a) => a.rule), resolved: result.resolved.map((a) => a.rule), signals }));
  return { statusCode: 200, body: '' };
}

exports.handler = withObs('alert-eval', run);
