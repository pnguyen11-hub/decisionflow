import { ambiguous, iPhoneModelsIn } from './domain.js';
const clean = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ');
const editions = '(?:\\s*(?:pro\\s*max|pro\\s*xl|plus|mini|ultra|pro|lite|max|xl|fe))?';
const quoteRx = (s) => s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&');

// Derive a family from the requested name so an unlisted brand can still have distinct generations.
export function otherModel(text, name) {
  const requested = clean(name);
  const model = requested.match(/(?:^|\s)([a-z]{2,})\s+([a-z]{0,3}\d+[a-z]?)\b/i);
  if (!model || /^(inch|macbook|pro|air|gb)$/i.test(model[1])) return false;
  const family = new RegExp(
    '\\b' + quoteRx(model[1]) + '\\s*([a-z]{0,3}\\d+[a-z]?' + editions + ')\\b',
    'gi'
  );
  const code = (x) => x.toLowerCase().replace(/\s/g, '');
  const expected = code([...requested.matchAll(family)][0]?.[1] || model[2]);
  return [...clean(text).matchAll(family)].some((m) => code(m[1]) !== expected);
}
export function evidenceBody(raw, name) {
  const body = raw.split(
    /\n(?:#{1,5}\s*)?(?:related (?:products|articles)|compare (?:all )?models|you may also like|more from|similar products|footnotes)\s*[:\n]/i
  )[0];
  if (otherModel(body, name)) return '';
  return body;
}
const normalize = (s) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[‐‑–—]/g, '-')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
export function matchesOption(title, name) {
  if (
    ambiguous(name) ||
    otherModel(title, name) ||
    /\b(?:case|cover|protector|accessories|replacement battery)\s+(?:for|compatible with)\b/i.test(title)
  )
    return false;
  const text = ' ' + normalize(title) + ' ';
  if (/iphone/i.test(name)) {
    const asked = iPhoneModelsIn(name),
      found = iPhoneModelsIn(title);
    if (asked.length && (!found.length || found.some((model) => model !== asked[0]))) return false;
  }
  const terms = normalize(name)
    .split(' ')
    .filter((t) => !['the', 'a', 'an', 'inch', 'in'].includes(t));
  if (/\b(vs|versus|compared|comparison)\b/i.test(title)) return false;
  if (/\bmacbook\b/i.test(name)) {
    if (/\bair\b/i.test(title) && /\bpro\b/i.test(title) && !/M\d\s+Pro/i.test(name)) return false;
    if (/\bM\d\s+(?:Pro|Max|Ultra)\b/i.test(title) && !/\bM\d\s+(?:Pro|Max|Ultra)\b/i.test(name))
      return false;
    if (
      /\bM[1-9]\b/gi.test(name) &&
      [...title.matchAll(/\bM([1-9])\b/gi)].some((m) => !new RegExp('\\bM' + m[1] + '\\b', 'i').test(name))
    )
      return false;
    const sizes = title.match(/\b(?:13|14|15|16)(?=.?(?:inch|["″]))/gi) || [];
    if (sizes.some((s) => !new RegExp('\\b' + s + '\\b').test(name))) return false;
  }
  const editions = /\b(ultra|plus|mini|max|pro|premium|lite|fe)\b/gi;
  if (
    !/\bmacbook\b/i.test(name) &&
    /iphone|pixel|galaxy|ipad|surface/i.test(name) &&
    [...title.matchAll(editions)].some((m) => !new RegExp('\\b' + m[1] + '\\b', 'i').test(name))
  )
    return false;
  return terms.every((t) => text.includes(' ' + t + ' '));
}

export function confirmedDate(published, title, category, excerpt, now) {
  const date = Date.parse(published || '');
  const introduced = excerpt.match(/(?:year introduced|launched|released)\s*[: ]+\s*(20\d{2})/i);
  const plausible =
    Number.isFinite(date) &&
    date <= Date.parse(now) &&
    (!introduced || new Date(date).getUTCFullYear() >= Number(introduced[1]));
  // Evergreen spec sheets often inherit a site-wide creation or copyright date.
  const corroborated =
    category !== 'Official' ||
    !/specifications|tech specs/i.test(title) ||
    (/(?:published|updated|posted)(?:\s+(?:on|date))?\s*[: ]/i.test(excerpt) &&
      excerpt
        .split(/\n/)
        .some(
          (line) =>
            /published|updated|posted/i.test(line) &&
            line.includes(new Date(Number.isFinite(date) ? date : 0).toISOString().slice(0, 10))
        ));
  return plausible && corroborated ? new Date(date).toISOString().slice(0, 10) : null;
}

// Page relevance is weaker than claim identity: an explicitly named option
// can share a page with other options, while its individual sections stay scoped.
export function mentionsOption(text, name) {
  if (!name || ambiguous(name)) return false;
  const parts=normalize(name).split(' ');
  const pattern=new RegExp('(?:^| )'+parts.map(quoteRx).join(' +')+'(?= |$)','g');
  const normalized=normalize(String(text||''));
  for (const hit of normalized.matchAll(pattern)) {
    const rest=normalized.slice(hit.index+hit[0].length);
    if (!/^ (?:pro max|pro xl|plus|mini|ultra|pro|lite|max|xl|fe)\b/.test(rest)) return true;
  }
  return false;
}
