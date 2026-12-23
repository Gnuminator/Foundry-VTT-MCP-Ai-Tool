import { describe, expect, it } from 'vitest';

import { pageText } from './page-text.js';

describe('pageText', () => {
  it('keeps the words and drops tags, spacing and entities', () => {
    expect(pageText('<h2 class="spaced">Quest&nbsp;Completed</h2>\n<p>Tom &amp; Ana</p>')).toBe(
      'QuestCompletedTom&Ana'
    );
  });

  it('leaves no tag behind when one is nested in another', () => {
    expect(pageText('<<b>script>alert(1)')).toBe('alert(1)');
  });

  it('reads a bare less-than sign as text, so unsaved and saved forms match', () => {
    expect(pageText('<p>HP < 5 and > 2</p>')).toBe(pageText('<p>HP &lt; 5 and &gt; 2</p>'));
  });
});
