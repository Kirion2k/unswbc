// Email via Resend's HTTP API (no SDK). Without a verified domain, Resend only delivers to the
// address that owns the Resend account, so sign up with the ALERT_EMAIL_TO address.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function sendEmail({ subject, html, text }) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.ALERT_EMAIL_TO;
  if (!key || !to) throw new Error('RESEND_API_KEY and ALERT_EMAIL_TO must be set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: process.env.ALERT_EMAIL_FROM || 'UNSWBC Monitor <onboarding@resend.dev>',
      to: to.split(',').map((s) => s.trim()),
      subject,
      html,
      text,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json(); // { id }
}

/** Minimal email shell: inline styles only (email clients ignore <style> blocks). */
function layout(title, bodyHtml) {
  const site = process.env.URL || '';
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f8f9fa;font-family:Inter,Arial,sans-serif;color:#0f172a">
<div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
<h1 style="margin:0 0 16px;font-size:20px;color:#1c3c6f">${esc(title)}</h1>
${bodyHtml}
${site ? `<p style="margin:24px 0 0;font-size:13px;color:#475569"><a href="${esc(site)}/admin" style="color:#1c3c6f">Open the dashboard</a> · <a href="${esc(site)}" style="color:#1c3c6f">${esc(site)}</a></p>` : ''}
</div></body></html>`;
}

function table(head, rows) {
  if (!rows.length) return '<p style="color:#475569;font-size:14px">No data.</p>';
  const td = (v, i) => `<td style="padding:6px 8px;border-top:1px solid #e2e8f0;font-size:14px;text-align:${i ? 'right' : 'left'}">${esc(v)}</td>`;
  const th = (v, i) => `<th style="padding:6px 8px;font-size:12px;color:#475569;text-align:${i ? 'right' : 'left'}">${esc(v)}</th>`;
  return `<table style="width:100%;border-collapse:collapse;margin:0 0 16px"><tr>${head.map(th).join('')}</tr>${rows
    .map((r) => `<tr>${r.map(td).join('')}</tr>`)
    .join('')}</table>`;
}

module.exports = { sendEmail, layout, table, esc };
