import { evidenceBody } from '../public/lib/identity.js';

const important =
  /capacity|storage|128\s*gb|weight|ounces|grams|\bdisplay|diagonal|playback|main camera|\bmp\b|\dmp|streamed|battery|rent|living area|commute|deposit|lease|monthly|price|tested|measured|in our test|\bi (?:found|used|noticed)|benchmarks?/i;
export function passages(item, name) {
  const pieces = [];
  for (const text of [item.raw_content, item.content]) {
    if (typeof text !== 'string') continue;
    const body = evidenceBody(text.slice(0, 40000).replace(/\r/g, ''), name);
    if (!body.trim()) continue;
    if (body.length <= 8000) {
      pieces.push(body);
      continue;
    }
    const lines = body.split(/\n|(?<=[.!?])\s+/);
    const selected = new Set();
    lines.forEach((line, i) => {
      if (important.test(line))
        for (let j = Math.max(0, i - 1); j < Math.min(i + 5, lines.length); j++) selected.add(j);
    });
    pieces.push(
      [...selected]
        .sort((a, b) => a - b)
        .map((i) => lines[i])
        .join('\n')
        .slice(0, 10000) || body.slice(0, 2400)
    );
  }
  return [...new Set(pieces)].join('\n').trim().slice(0, 13500);
}
