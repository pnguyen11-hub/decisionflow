// The same catalog is used by the Worker, scoring controls and report.
export const profiles = {
  housing: ['rent', 'commute', 'area', 'deposit', 'lease'],
  transport: ['monthly', 'upfront', 'commute', 'trip'],
  phone: ['price','display','playback','streamed','grams','capacity','camera'],
  tablet: ['price','display','grams','capacity','web'],
  laptop: ['price','display','weight','ram','ssd','web','video'],
  headphones: ['price','listening','grams'],
  television: ['price','display','refresh'],
  wearable: ['price','runtime','grams'],
  electronics: ['price','grams'],
  // Retain the original row schema for previously saved device reports.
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
  ram: metric('Base memory', 'GB', 1, 'Standard installed RAM of the base configuration'),
  display: metric('Display size', 'in', 0, 'Diagonal screen size'),
  playback: metric('Video playback', 'hours', 1, 'Manufacturer maximum, local video playback'),
  streamed: metric('Streamed video playback', 'hours', 1, 'Manufacturer maximum, streamed playback'),
  grams: metric('Weight', 'g', -1, 'Product weight without packaging or accessories'),
  capacity: metric('Base internal storage', 'GB', 1, 'Standard internal capacity of the base configuration'),
  camera: metric('Main camera resolution', 'MP', 0, 'Main rear camera sensor, not a camera quality score'),
  listening: metric('Listening time', 'hours', 1, 'One charge, noise cancellation on'),
  refresh: metric('Native refresh rate', 'Hz', 1, 'Native panel rate'),
  runtime: metric('Typical battery life', 'hours', 0, 'Manufacturer typical-use claim; test methods vary'),
  total: metric('Estimated total cost', 'USD', -1, 'Your selected time horizon and confirmed cost assumptions'),
  personal: metric('Fit for my intended use', 'out of 5', 1, 'Your source-linked assessment against the same goal'),
  rent: metric('Monthly rent', 'USD/mo', -1, 'Base rent, before fees'),
  monthly: metric('Monthly cost', 'USD/mo', -1, 'Published recurring charge'),
  price: metric('Purchase price', 'USD', -1, 'Current single purchase, before tax'),
  upfront: metric('Upfront cost', 'USD', -1, 'One-time, nonrefundable cost'),
  deposit: metric('Security deposit', 'USD', -1, 'Deposit due at move-in. Check refund conditions.'),
  commute: metric('One-way commute', 'min', -1, 'One way, same destination and travel mode'),
  trip: metric('Cost per trip', 'USD/trip', -1, 'Same route, one way'),
  time: metric('Time required', 'hours', -1, 'Same task and scope'),
  area: metric('Floor area', 'sq ft', 1, 'Interior living area'),
  lease: metric('Lease length', 'months', 0, 'Lease term'),
  term: metric('Commitment', 'months', -1, 'Minimum contract term'),
  web: metric('Wireless web battery', 'hours', 1, 'Manufacturer maximum, wireless web test; compare only equivalent conditions'),
  video: metric('Streaming battery', 'hours', 1, 'Manufacturer maximum, video streaming test; compare only equivalent conditions'),
  weight: metric('Weight', 'kg', -1, 'Device alone'),
  thunderbolt: metric('Thunderbolt 4 ports', 'ports', 1, 'Built-in Thunderbolt 4 ports only'),
  ssd: metric('Standard SSD', 'GB', 1, 'Base storage only, excludes optional upgrades')
};
export const profileLabels = {
  phone:'Phones', tablet:'Tablets', laptop:'Laptops', headphones:'Headphones',
  television:'TVs and monitors', wearable:'Smartwatches', electronics:'Mixed electronics',
  housing:'Housing', transport:'Transportation', service:'Services and plans', general:'Other decision'
};
const productTypes = [
  ['headphones', /\b(?:airpods|earbuds?|headphones?|headsets?|wh-1000xm\w*|wf-1000xm\w*|galaxy buds|pixel buds|quietcomfort)\b/i],
  ['wearable', /\b(?:apple watch|pixel watch|galaxy watch|smartwatch|fitbit|garmin)\b/i],
  ['tablet', /\b(?:ipad|tablets?|galaxy tab|pixel tablet|surface pro|kindle fire)\b/i],
  ['laptop', /\b(?:macbook|laptops?|thinkpad|chromebook|surface laptop|galaxy book|zenbook|vivobook|ideapad|inspiron|dell xps|latitude|elitebook|probook|rog zephyrus|hp spectre|acer aspire)\b/i],
  ['phone', /\b(?:iphone|phones?|smartphones?|pixel(?:\s+\d+[a-z]?)?|galaxy\s+(?:[sazmf]\s?\d+|z\s+(?:flip|fold)\s?\d*|note)|oneplus|xperia|redmi|moto g)\b/i],
  ['television', /\b(?:televisions?|tvs?|smart tv|monitor|bravia|ultragear)\b/i]
];
export function typeFor(name) {
  if(/\b(?:phone plan|mobile plan|internet plan|streaming subscription|mobile subscription)\b/i.test(name))return 'service';
  for (const [type, pattern] of productTypes) if (pattern.test(name)) return type;
  if (/apartment|studio|housing|dorm|renting|on.campus|residence hall/i.test(name)) return 'housing';
  if (/\b(uber|lyft|bus|rideshare|ride|taxi|car|vehicle|driving|transit|train|biking|cycling|walking)\b/i.test(name)) return 'transport';
  if (/subscription|plan\b|membership|service|netflix|spotify|hulu|disney\+|apple music|youtube premium|internet provider/i.test(name)) return 'service';
  return 'general';
}
export function profileFor(names) {
  const types = names.map(typeFor);
  if (types.every(t => t === types[0])) return types[0] || 'general';
  if (types.every(t => productTypes.some(([key]) => key === t))) return 'electronics';
  const known = [...new Set(types.filter(t => t !== 'general'))];
  return known.length===1 && ['housing','transport','service'].includes(known[0]) ? known[0] : 'general';
}
export function profileForContext(names, context = '') {
  const detected=profileFor(names);
  if(detected!=='general'||names.some(n=>typeFor(n)!=='general'))return detected;
  return typeFor(context);
}
export function criteriaFor(profile, names) {
  const keys=profiles[profile];
  if(profile!=='laptop' || !names.length || !names.every(name=>/\bMacBook\b/i.test(name))) return keys;
  const baseM4=names.every(name=>/\bM4\b/i.test(name) && !/\bM4\s+(?:Pro|Max)\b/i.test(name));
  return [...keys,...(baseM4?['thunderbolt']:[])];
}
export function resolveProfile(names, hint) {
  const type = profileFor(names);
  if(new Set(names.map(typeFor).filter(t=>t!=='general')).size>1)return type;
  return type !== 'general' || !Object.hasOwn(profileLabels,hint) ? type : hint;
}
export function iPhoneModelsIn(text) {
  return [...text.toLowerCase().matchAll(/iphone\s+(?:se|air|\d+[a-z]?)(?:\s+(?:pro max|pro|plus|mini|air))?\b/g)].map(hit=>hit[0]);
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
    const label = 'option ' + String.fromCharCode(65 + i);
    if (typeof v?.name !== 'string' || !v.name.trim()) throw Error('Enter a name for ' + label + '.');
    if (v.name.trim().length < 2 || v.name.trim().length > 100) throw Error('Use 2 to 100 characters for ' + label + '.');
    if (/[\x00-\x1f<>{}\\]/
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
