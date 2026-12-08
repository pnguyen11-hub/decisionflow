// The same catalog is used by the Worker, scoring controls and report.
export const profiles = {
  housing: ['rent', 'commute', 'area', 'deposit', 'lease'],
  transport: ['monthly', 'upfront', 'commute', 'trip'],
  device: ['price', 'web', 'video', 'weight', 'thunderbolt', 'ssd'],
  service: ['monthly', 'upfront', 'term'],
  general: ['price', 'monthly', 'time', 'term']
};
const metric = (label, unit, direction, basis) => ({
  label,
  unit,
  direction,
  basis
});
export const metrics = {
  total: metric('Estimated total cost', 'USD', -1, 'Your selected time horizon and confirmed cost assumptions'),
  personal: metric('Fit for my intended use', 'out of 5', 1, 'Your source-linked assessment against the same goal'),
  rent: metric('Monthly rent', 'USD/mo', -1, 'Base rent, before fees'),
  monthly: metric('Monthly cost', 'USD/mo', -1, 'Published recurring charge'),
  price: metric('Purchase price', 'USD', -1, 'Current single purchase, before tax'),
  upfront: metric('Upfront cost', 'USD', -1, 'One-time, nonrefundable cost'),
  deposit: metric('Security deposit', 'USD', -1, 'Refundable amount due at move-in'),
  commute: metric('One-way commute', 'min', -1, 'One way, same destination and travel mode'),
  trip: metric('Cost per trip', 'USD/trip', -1, 'Same route, one way'),
  time: metric('Time required', 'hours', -1, 'Same task and scope'),
  area: metric('Floor area', 'sq ft', 1, 'Interior living area'),
  lease: metric('Lease length', 'months', 0, 'Lease term'),
  term: metric('Commitment', 'months', -1, 'Minimum contract term'),
  web: metric('Wireless web battery', 'hours', 1, 'Manufacturer maximum, wireless web test'),
  video: metric('Streaming battery', 'hours', 1, 'Manufacturer maximum, video streaming test'),
  weight: metric('Weight', 'kg', -1, 'Device alone'),
  thunderbolt: metric('Thunderbolt 4 ports', 'ports', 1, 'Built-in Thunderbolt 4 ports only'),
  ssd: metric('Standard SSD', 'GB', 1, 'Base storage only, excludes optional upgrades')
};
export function profileFor(names) {
  const value = names.join(' ').toLowerCase();
  if (/apartment|studio|housing|dorm|renting|on.campus|residence hall/.test(value)) return 'housing';
  if (/\b(uber|lyft|bus|ride|car|transit|train|biking)\b/.test(value)) return 'transport';
  if (/macbook|laptop|ipad|iphone|tablet|thinkpad|pixel|galaxy|surface/.test(value)) return 'device';
  if (/subscription|plan\b|membership|service/.test(value)) return 'service';
  return 'general';
}
export function publicURL(raw) {
  if (!raw || typeof raw !== 'string' || raw.length > 1800) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname))
      return '';
    if (/\.(?:local|localhost|internal|invalid|test|onion|lan|home|arpa)$/i.test(u.hostname)) return '';
    u.hash = '';
    for (const key of [...u.searchParams.keys()])
      if (/^utm_|^(fbclid|gclid)$/i.test(key)) u.searchParams.delete(key);
    return u.href;
  } catch {
    return '';
  }
}
export function ambiguous(name) {
  return /macbook\s+(?:air|pro)/i.test(name) && (!/\bM[1-9]\b/i.test(name) || !/\b(?:13|14|15|16)(?:[ -]?inch|["″])?/i.test(
    name));
}
export const highStakes = text =>
  /\b(medic(?:al|ine|ation)|treatment|surgery|insulin|diagnosis|cancer|legal|lawsuit|visa|invest(?:ing|ment)?|mortgage|loan|stock|retirement|insurance|therapy|antidepressant|antibiotic|tax)\b/i
  .test(text);
export function validateOptions(raw) {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 4) throw Error('Enter two to four options.');
  const options = raw.map((v, i) => {
    if (typeof v?.name !== 'string' || v.name.trim().length < 2 || v.name.trim().length > 100 || /[\x00-\x1f<>{}\\]/
      .test(v.name) || /:\/\//.test(v.name)) throw Error('Use a short option name and put links in the website field.');
    const url = v.url ? publicURL(v.url) : '';
    if (v.url && (!url || new URL(url).search || /\s/.test(v.url))) throw Error(
      'Use a public HTTPS link without tracking or private query details.');
    return {
      id: 'o' + (i + 1),
      name: v.name.trim(),
      url
    };
  });
  if (new Set(options.map(o => o.name.toLowerCase())).size !== options.length) throw Error(
    'Give each option a different name.');
  return options;
}
