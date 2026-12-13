const { insert } = require('./supabase');

/**
 * Wrap a Netlify function handler: emits one structured JSON log line per invocation
 * (visible in the free Netlify function log) and records it in function_invocations.
 */
function withObs(fn, handler) {
  return async function observed(event, context) {
    const start = Date.now();
    let res;
    let err;
    try {
      res = await handler(event, context);
      return res;
    } catch (e) {
      err = e;
      throw e;
    } finally {
      const status = res?.statusCode ?? 500;
      const row = {
        fn,
        status,
        duration_ms: Date.now() - start,
        error: err ? String(err.message || err).slice(0, 300) : status >= 400 ? `http_${status}` : null,
      };
      console.log(JSON.stringify({ level: status >= 500 ? 'error' : 'info', ts: new Date().toISOString(), ...row }));
      // Awaited (with a 2s cap inside insert) because Lambda may freeze un-awaited work.
      await insert('function_invocations', [row]);
    }
  };
}

module.exports = { withObs };
