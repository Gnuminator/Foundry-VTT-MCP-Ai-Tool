import { describe, expect, it } from 'vitest';

import { pageText } from './page-text.js';

describe('pageText', () => {
  it('keeps the words and drops tags, spacing and entities', () => {
    expect(pageText('<h2 class="spaced">Quest&nbsp;Completed</h2>\n<p>Tom &amp; Ana</p>')).toBe(
      'QuestCompletedTomAna'
    );
  });

  it('matches entities as sent with the characters Foundry saves', () => {
    expect(pageText('<p>Barov&apos;s ring &mdash; safe&hellip; k&aelig;de &#8217;</p>')).toBe(
      pageText("<p>Barov's ring \u2014 safe\u2026 k\u00e6de \u2019</p>")
    );
  });

  it('leaves no tag behind when one is nested in another', () => {
    expect(pageText('<<b>script>alert(1)')).toBe('alert1');
  });

  it('reads a bare less-than sign as text, so unsaved and saved forms match', () => {
    expect(pageText('<p>HP < 5 and > 2</p>')).toBe(pageText('<p>HP &lt; 5 and &gt; 2</p>'));
  });
});
