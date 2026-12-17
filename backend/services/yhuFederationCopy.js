function formatFederationOpportunityTitle(role, location = '') {
  const name = String(role || '').trim() || 'strategic contact';
  const first = name.split(/[^a-z]+/i)[0];
  const titleRole = first.toLowerCase() === 'owner'
    ? name.replace(/^owner/i, 'owner')
    : name;
  const acronym = /^[A-Z]{2,}$/.test(first) && !/^CEO$/i.test(first);
  const takesAn = acronym ? /^[AEFHILMNORSX]/.test(first)
    : /^(honest|honou?r|hour|heir)/i.test(first)
      || (/^[aeiou]/i.test(first) && !/^(uni[^nmd]|use|user|usual|eu|one)/i.test(first));
  return `Connect with ${takesAn ? 'an' : 'a'} ${titleRole}${location ? ` in ${location}` : ''}`;
}

module.exports = { formatFederationOpportunityTitle };
