import {hardwareField,exactMass} from './hardware.js';
const clean = (text) =>
  text
    .replace(/[*#_|]/g, ' ')
    .replace(/^[\s•-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
const unsafe =
  /\b(?:not|isn't|never|hypothetical|disputed|incorrect|case weighs|shipping|packaged|packaging|estimated|rumou?r|optional|notebook and charger)\b/i;

export function storageChoices(text) {
  const line = clean(text);
  if (unsafe.test(line) || /\d\s*[-–—]\s*\d/.test(line)) return [];
  const parts = line.match(
    /^(?:capacity|(?:internal )?storage(?: options| capacities| configurations)?|available (?:storage(?: configurations)?|in))(?:\^\d|\[\d+\]|[¹²³])?(?:\s*[:|]\s*|\s+)(?:include[s]?\s+|are\s+)?(\d[\s\S]*)$/i
  );
  if (!parts) return [];
  const body = parts[1].replace(/[*†¹²³]/g, '');
  if (
    body.length > 220 ||
    !body ||
    body.replace(/\d+(?:\.\d+)?\s*(?:gb|tb)?/gi, '').replace(/[,/&•.\s-]|\band\b|\bor\b/gi, '')
  )
    return [];
  const units = [...body.matchAll(/(gb|tb)\b/gi)].map((m) => m[1].toLowerCase());
  return [
    ...new Set(
      [...body.matchAll(/(\d{1,4}(?:\.\d+)?)\s*(gb|tb)?/gi)].map((m) => {
        const unit = m[2]?.toLowerCase() || (new Set(units).size === 1 ? units[0] : '');
        return unit ? Number(m[1]) * (unit === 'tb' ? 1000 : 1) : NaN;
      })
    )
  ]
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
}

export function blocks(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim()) out.push(line.trim());
    if (
      !/^(?:capacity|storage|weight|video playback(?: \(streamed\))?|display size|monthly rent)\s*[:¹²³\d]*$/i.test(
        clean(line)
      )
    )
      continue;
    let end = i + 1;
    while (
      end < lines.length &&
      end - i <= 9 &&
      (!lines[end].trim() || /^(?:up to\s+)?\d/i.test(clean(lines[end])))
    )
      end++;
    if (end > i + 1) out.push(lines.slice(i, end).join('\n').trim());
  }
  return out;
}

export function fieldValue(key, quote, official, strict, proposed = false) {
  const line = clean(quote);
  if (quote.includes('|') && quote.split('|').filter((x) => x.trim()).length > 2) return null;
  if (unsafe.test(line) || /(\d)\s*[–—-]\s*\d/.test(line)) return null;
  const exact=hardwareField(key,quote)??exactMass(quote,key);
  if(exact!==null)return exact;
  // Do not fall back to a permissive weight regex for a contradictory
  // explicit dual-unit statement.
  if(['grams','weight'].includes(key)&&/\d+\s*(?:kg|g|lbs?|pounds?|ounces?|oz)\s*\(/i.test(line))return null;
  const base = strict(key, line);
  if (base !== null) return base;
  if (key === 'capacity' && official && /^(?:capacity|storage options)\b/i.test(line)) {
    const sizes = storageChoices(quote);
    if (sizes.length >= 2 && sizes[0] > 0) return sizes[0];
  }
  if (key === 'grams' || key === 'weight') {
    const mass =
      line.match(
        /^(?:(?:device |product )?weight\s*:?\s*|(?:it |the (?:device|handset|phone) )?weighs\s+)(\d+(?:\.\d+)?)\s*(kilograms?|kg|grams?|g|ounces?|oz)\b(?:\s*\([^)]*\))?\.?$/i
      ) ||
      (proposed &&
        /(?:in the hand|weighs|weighed|weight)\b/i.test(line) &&
        !/less than|more than|lighter|heavier|about|around|accessor|battery alone|without the battery/i.test(
          line
        ) &&
        line.match(/^[^\d]*(\d+(?:\.\d+)?)\s*(kilograms?|kg|grams?|g|ounces?|oz)\.?$/i));
    if (mass) {
      const grams = Number(mass[1]) * (/^k/i.test(mass[2]) ? 1000 : /^o/i.test(mass[2]) ? 28.349523125 : 1);
      return Number((key === 'grams' ? grams : grams / 1000).toFixed(key === 'grams' ? 1 : 3));
    }
  }
  if (key === 'display') {
    const m = line.match(
      /^(\d+(?:\.\d+)?)[- ]inch\s+\(diagonal\)\s+(?:all.screen\s+)?(?:OLED|LCD|LED(?:-backlit)?|Super Retina XDR)\s+display\b/i
    );
    if (m) return Number(m[1]);
  }
  if (key === 'camera') {
    const m = line.match(/^(\d+)\s*MP (?:Fusion )?Main(?: camera)?\s*:\s*\d+(?:\.\d+)?\s*mm\b/i);
    if (m) return Number(m[1]);
  }
  // Convert explicitly labeled measurements across categories. Preserve
  // the original citation and never infer currencies, test methods or periods.
  if(key==='area'){
    const m=line.match(/^(?:floor area|interior area|living area|floor space)\s*:?\s*(\d+(?:\.\d+)?)\s*(?:m2|m²|sq\.?\s*m|square met(?:er|re)s)\.?$/i);
    if(m)return Number((Number(m[1])*10.7639104167).toFixed(1));
  }
  if(['term','lease'].includes(key)){
    const m=line.match(key==='term'?/^(?:minimum (?:term|commitment)|contract term)\s*:?\s*(\d+(?:\.\d+)?)\s*years?\.?$/i:/^lease (?:length|term)\s*:?\s*(\d+(?:\.\d+)?)\s*years?\.?$/i);
    if(m)return Number(m[1])*12;
  }
  if(key==='commute'){
    const m=line.match(/^one[- ]way commute\s*:?\s*(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)(?:\s+(\d+)\s*(?:minutes?|mins?|m))?\.?$/i);
    if(m&&(!m[2]||Number(m[2])<60))return Number(m[1])*60+Number(m[2]||0);
  }
  if(key==='time'){
    const m=line.match(/^time required\s*:?\s*(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)\.?$/i);
    if(m)return Number((Number(m[1])/60).toFixed(3));
  }
  if(['web','video'].includes(key)&&official){
    const method=key==='web'?'(?:wireless web(?: browsing)?|Wi-Fi web browsing)':'(?:video streaming|streaming video)';
    const m=line.match(new RegExp('^up to (\\d+(?:\\.\\d+)?)\\s*(?:hours?|hrs?|h)\\s*(?:of )?'+method+'\\.?$','i'))||
      line.match(new RegExp('^(?:battery life \\()?'+method+'(?:\\))?(?: battery life)?\\s*:\\s*up to (\\d+(?:\\.\\d+)?)\\s*(?:hours?|hrs?|h)\\.?$','i'));
    if(m)return Number(m[1]);
  }
  // The model may locate a sentence that a labeled-field parser cannot read.
  // Accept only an unambiguous relation and the one quantity with the right unit.
  if (
    proposed &&
    !/\b(?:former|past|old|about|around|upgrade|up to an extra|instead of|rather than|roughly|between|versus|other|additional|maximum capacity|front camera)\b/i.test(
      line
    )
  ) {
    const basis = {
      capacity: [
        /\b(?:starts? (?:at|with)|base (?:model|configuration) (?:has|includes)|standard (?:model|configuration) (?:has|includes))\b/i,
        /(\d+(?:\.\d+)?)\s*GB\b/gi
      ],
      display: [/\bdiagonal(?:ly)?\b/i, /(\d+(?:\.\d+)?)[- ]inch(?:es)?\b/gi],
      camera: [
        /\b(?:main|primary) (?:rear )?(?:sensor|camera)\b/i,
        /(\d+(?:\.\d+)?)\s*(?:MP|megapixels?)\b/gi
      ],
      area: [
        /\b(?:interior|living|floor) (?:space|area)\b/i,
        /(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:sq\.? ft|square feet)\b/gi
      ],
      rent: [
        /\b(?:base rent|monthly rent|rents? for)\b.*(?:per month|a month|monthly|\/mo)/i,
        /(?:USD\s*\$?|US\$)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/gi
      ],
      commute: [/\bone[- ]way (?:commute|journey|trip)\b/i, /(\d+(?:\.\d+)?)\s*minutes?\b/gi],
      playback: [/\b(?:local|offline|downloaded) video\b/i, /(\d+(?:\.\d+)?)\s*hours?\b/gi],
      streamed: [/\b(?:streaming video|streamed video|video streaming)\b/i, /(\d+(?:\.\d+)?)\s*hours?\b/gi]
    }[key];
    if (
      basis &&
      basis[0].test(line) &&
      (!['playback', 'streamed'].includes(key) || (official && /up to/i.test(line))) &&
      (key !== 'capacity' || /\b(?:storage|capacity)\b/i.test(line))
    ) {
      const quantities = [...line.matchAll(basis[1])];
      if (quantities.length === 1 && !/\d+\s*(?:or|to|[-–—])\s*\d/i.test(line))
        return Number(quantities[0][1].replaceAll(',', ''));
    }
  }
  return null;
}
