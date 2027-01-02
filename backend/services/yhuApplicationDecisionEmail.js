const crypto = require('node:crypto');

const DIVISIONS = {
  academyApplication: {
    label: 'Academy', enter: 'Open Academy from your dashboard to begin your roadmap and learning activities.',
    wait: 'Continue developing your readiness and review your application status in Academy.',
    reject: 'Review the Academy requirements and submit a new application when you are ready.'
  },
  plazaApplication: {
    label: 'Plaza', enter: 'Open Plaza from your dashboard and complete your directory profile to explore opportunities.',
    wait: 'Strengthen your Academy profile and economic signal before the next review.',
    reject: 'Review the Plaza requirements and apply again with stronger evidence when ready.'
  },
  federationApplication: {
    label: 'Federation', enter: 'Open Federation from your dashboard and explore its strategic opportunities.',
    wait: 'Build stronger Plaza outcomes and evidence before the next review.',
    reject: 'Review the Federation requirements and strengthen your Plaza outcomes before reapplying.'
  },
  plazaPatronApplication: {
    label: 'Plaza Patron', enter: 'Open Plaza to review your Patron responsibilities and regional workspace.',
    wait: 'Continue developing your leadership evidence and check your Patron application status.',
    reject: 'Review the Patron leadership requirements before submitting a stronger application.'
  }
};
const ACTIONS = new Set(['approved', 'rejected', 'waitlisted', 'unlock_granted', 'unlock_updated', 'unlock_removed']);
const clean = value => String(value ?? '').trim();
const escapeHtml = value => clean(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validEmail = value => /^[^\s@<>,;:"\\]+@[^\s@<>,;:"\\]+\.[^\s@<>,;:"\\]+$/.test(value) && value.length <= 254;

function renderDecisionEmail({ field, action, name, expiresAt }) {
  const division = DIVISIONS[field];
  if (!division || !ACTIONS.has(action)) throw new Error('Unsupported application email');
  const label = division.label;
  const expiry = clean(expiresAt);
  const expiryDate = Date.parse(expiry);
  const expiryCopy = expiry && Number.isFinite(expiryDate) ? ' The unlock expires on ' + new Date(expiryDate).toISOString().replace('T',' ').slice(0,16) + ' UTC.' : '';
  const message = {
    approved: ['Application Approved', 'Your ' + label + ' application has been approved.', division.enter],
    rejected: ['Application Not Approved', 'Your ' + label + ' application was not approved at this time.', division.reject],
    waitlisted: ['Application Waitlisted', 'Your ' + label + ' application has been placed on the waitlist; this is not an approval.', division.wait],
    unlock_granted: ['Manual Application Unlock Granted', 'Your ' + label + ' application eligibility has been manually unlocked.' + expiryCopy, 'Open your dashboard to review the application requirements. This does not by itself approve membership.'],
    unlock_updated: ['Manual Application Unlock Updated', 'Your ' + label + ' manual application unlock has been updated.' + expiryCopy, 'Open your dashboard to review your current application eligibility.'],
    unlock_removed: ['Manual Application Unlock Removed', 'Your ' + label + ' manual application unlock has been removed.', 'Open your dashboard to review the current application eligibility and requirements. This is not a membership rejection.']
  }[action];
  const subject = 'YH Universe - ' + label + ' ' + message[0];
  const greeting = 'Hello ' + (clean(name).slice(0,120) || 'Member') + ',';
  const text = [greeting,message[1],message[2],'Open Young Hustlers Universe: https://younghustlersuniverse.com/','If unexpected, contact support@younghustlers.net.'].join('\n\n');
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escapeHtml(subject)+'</title></head><body style="margin:0;background:#0b0e14;color:#e5e7eb;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0b0e14"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:600px;border:1px solid #665736;border-radius:16px;background:#111620"><tr><td style="padding:24px"><img src="https://younghustlersuniverse.com/images/logo.png" width="44" height="44" alt="YH Universe"><p style="font-size:13px;color:#d9bd7a">YOUNG HUSTLERS UNIVERSE • '+escapeHtml(label.toUpperCase())+'</p><h1 style="font-size:24px;color:#f2dfac">'+escapeHtml(message[0])+'</h1><p>'+escapeHtml(greeting)+'</p><p>'+escapeHtml(message[1])+'</p><p><strong>Next step</strong><br>'+escapeHtml(message[2])+'</p><p><a style="display:inline-block;background:#d9bd7a;color:#0b0e14;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold" href="https://younghustlersuniverse.com/">Open Young Hustlers Universe</a></p><p style="font-size:12px;color:#a8b0bf">If unexpected, contact support@younghustlers.net.</p></td></tr></table></td></tr></table></body></html>';
  return {subject,text,html};
}

function eventKey({userId,field,applicationId,action,transition=''}) {
  if (!clean(userId) || !clean(applicationId) || !DIVISIONS[field] || !ACTIONS.has(action)) return '';
  return crypto.createHash('sha256').update(JSON.stringify([clean(userId),field,clean(applicationId),action,clean(transition)])).digest('hex');
}

// Only an explicitly persisted new decision can call this function.
// An atomic unique claim precedes sending. An ambiguous SMTP failure is not retried
// automatically; the audit state is retained for operator investigation.
async function dispatchDecisionEmail({ client, sendMail, userId, field, application, user={}, action, changed, transition='', expiresAt }) {
  if (!changed || !DIVISIONS[field] || !ACTIONS.has(action)) return { decisionEmailSent:false, decisionEmailStatus:'not_needed', decisionEmailError:'' };
  const key = eventKey({userId,field,applicationId:application?.id,action,transition});
  const to = clean(application?.email || user.email).toLowerCase();
  if (!key || !validEmail(to)) return {decisionEmailSent:false,decisionEmailStatus:'not_sent',decisionEmailError:'Missing or invalid applicant email or application identity.'};
  const name = user.fullName || user.name || user.displayName || application.fullName || application.name || user.username || 'Member';
  const mail = renderDecisionEmail({field,action,name,expiresAt});
  const fail = (status,error) => ({decisionEmailSent:false,decisionEmailStatus:status,decisionEmailError:error});
  try {
    const claim = await client.from('yhu_application_email_deliveries').insert({event_key:key,division:field,action,state:'claimed'});
    if (claim.error?.code === '23505') return fail('already_claimed','');
    if (claim.error) return fail('not_sent','Email delivery claim could not be saved.');
  } catch { return fail('not_sent','Email delivery claim could not be saved.'); }
  let accepted = false;
  try {
    const info = await sendMail({to,...mail});
    if (!Array.isArray(info?.accepted) || !info.accepted.some(value => clean(value).toLowerCase() === to) || (Array.isArray(info.rejected) && info.rejected.length)) throw new Error('Provider acceptance unknown');
    accepted = true;
  } catch {
    try { await client.from('yhu_application_email_deliveries').update({state:'failed_or_unknown',finished_at:new Date().toISOString()}).eq('event_key',key); } catch {}
    return fail('failed_or_unknown','Email acceptance could not be verified. Do not repeat the application decision.');
  }
  try {
    const recorded = await client.from('yhu_application_email_deliveries').update({state:'accepted',finished_at:new Date().toISOString()}).eq('event_key',key);
    if (recorded.error) return {decisionEmailSent:accepted,decisionEmailStatus:'accepted_unrecorded',decisionEmailError:'Email accepted; delivery record update failed.'};
  } catch { return {decisionEmailSent:accepted,decisionEmailStatus:'accepted_unrecorded',decisionEmailError:'Email accepted; delivery record update failed.'}; }
  return {decisionEmailSent:true,decisionEmailStatus:'accepted',decisionEmailError:''};
}

function manualTransition(previous, override) {
  const before = previous && typeof previous === 'object' ? previous : {};
  const beforeActive = before.unlocked === true || before.active === true;
  const afterActive = override.unlocked === true;
  if (!beforeActive && !afterActive) return null;
  const oldExpiry = clean(before.expiresAt);
  const newExpiry = clean(override.expiresAt);
  if (beforeActive && afterActive && oldExpiry === newExpiry) return null;
  return { action: !beforeActive ? 'unlock_granted' : !afterActive ? 'unlock_removed' : 'unlock_updated',
    transition: JSON.stringify([clean(before.updatedAt),beforeActive,oldExpiry,afterActive,newExpiry]) };
}

module.exports = { renderDecisionEmail, eventKey, dispatchDecisionEmail, manualTransition };
