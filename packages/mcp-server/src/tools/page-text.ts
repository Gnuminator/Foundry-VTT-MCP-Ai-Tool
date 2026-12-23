/**
 * Strips tags until a pass changes nothing, so no tag can be rebuilt from what is left. Like the
 * HTML parser, only "<" before a letter, "/" or "!" starts a tag: a bare "HP < 5" stays text.
 */
function withoutTags(html: string): string {
  let text = html;
  let before: string;
  do {
    before = text;
    text = text.replace(/<[a-zA-Z/!][^<>]*>/g, '');
  } while (text !== before);
  return text;
}

/** A journal page's words only: no tags, no spacing, and the entities Foundry writes decoded. */
export function pageText(html: string): string {
  const entities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    '#39': "'",
    nbsp: ' ',
  };
  return withoutTags(html)
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_all, name: string) => entities[name] ?? '')
    .replace(/\s+/g, '');
}
