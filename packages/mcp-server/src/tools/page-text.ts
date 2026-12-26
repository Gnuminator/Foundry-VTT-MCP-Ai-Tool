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

/**
 * What is compared between the text sent and the page saved: plain letters and digits only.
 * Foundry rewrites saved HTML (`&mdash;` becomes a dash, `&` becomes `&amp;`), so entity
 * references, punctuation, accented letters and spacing are left out of the comparison.
 */
export function pageText(html: string): string {
  return withoutTags(html)
    .replace(/&(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);/g, '')
    .replace(/[^a-zA-Z0-9]/g, '');
}

/** Verified means the saved page holds the new text, not merely that something changed. */
export function assertPageHolds(saved: unknown, added: string): void {
  if (!pageText(typeof saved === 'string' ? saved : '').includes(pageText(added))) {
    throw new Error(
      'Journal update verification failed: the new text is not in the saved page. Check the journal before trying again.'
    );
  }
}
