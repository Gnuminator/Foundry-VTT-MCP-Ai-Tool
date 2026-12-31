import { describe, expect, it } from 'vitest';

import { prepareCopyHtml, stripSecretBlocks } from './strip-secrets.js';

const strip = (html: string): string => stripSecretBlocks(html).html;

describe('stripSecretBlocks', () => {
  it('removes a section.secret with everything inside it and keeps the rest', () => {
    expect(
      stripSecretBlocks(
        '<p>Before.</p><section class="secret" id="secret-a1"><p>Hidden.</p></section><p>After.</p>'
      )
    ).toEqual({ html: '<p>Before.</p><p>After.</p>', removed: 1 });
  });

  it('removes revealed secret blocks too (still secret blocks in the source)', () => {
    expect(
      strip('<section class="secret revealed" id="s"><p>Shown once.</p></section><p>x</p>')
    ).toBe('<p>x</p>');
  });

  it('removes nested and wrapped secrets, any tag, any secret-like class, any case', () => {
    const html =
      '<div><section class="secret"><h2>A</h2></section><p>keep</p></div>' +
      '<secret-block><section class="secret"><p>B</p></section></secret-block>' +
      '<p class="gm-only">C</p><span class="Secret">D</span><p class="note secret">E</p>' +
      '<div class="gmnote">F</div><div class="gm-note">G</div><div class="gmonly">H</div>';
    const out = stripSecretBlocks(html);
    expect(out.html).toBe('<div><p>keep</p></div>');
    expect(out.removed).toBe(8);
  });

  it('cuts a secret at its own end tag, not at an inner one', () => {
    expect(
      strip(
        '<section class="secret"><section><p>inner</p></section><p>still secret</p></section><p>out</p>'
      )
    ).toBe('<p>out</p>');
  });

  it('counts a secret inside a secret once', () => {
    expect(
      stripSecretBlocks('<section class="secret"><div class="secret">x</div></section>').removed
    ).toBe(1);
  });

  it('drops an unclosed secret block with everything after it', () => {
    expect(strip('<p>ok</p><section class="secret"><p>never closed')).toBe('<p>ok</p>');
  });

  it('drops HTML comments', () => {
    expect(strip('<p>a<!-- GM: the wine is poisoned --></p>')).toBe('<p>a</p>');
  });

  it('keeps classes that only contain the word', () => {
    expect(strip('<p class="secretary">Ms. Smith</p>')).toBe('<p class="secretary">Ms. Smith</p>');
  });

  it('keeps formatting, links, images, enrichers and entities as they were (a copy uses prepareCopyHtml)', () => {
    const html =
      '<h2>Title</h2><p><strong>Bold</strong> &amp; <em>it</em> &lt;tag&gt;&nbsp;Café</p>' +
      '<p>@UUID[JournalEntry.abc.JournalEntryPage.def]{the map} [[/r 1d20]]</p>' +
      '<p><a href="https://example.com/x?a=1&amp;b=2">link</a><img src="maps/a.webp" alt="A"><br></p>' +
      '<table><tbody><tr><td>1</td></tr></tbody></table>';
    expect(strip(html)).toBe(html);
  });

  it.each(['noembed', 'noframes', 'plaintext', 'xmp'])(
    'drops <%s>, whose content the parser reads as plain text',
    tag => {
      const html = `<p>a</p><${tag}><section class="secret">x</section></${tag}>`;
      expect(stripSecretBlocks(html)).toEqual({ html: '<p>a</p>', removed: 0 });
    }
  );

  it('keeps an iframe but empties it', () => {
    const html = '<iframe src="x"><section class="secret">x</section></iframe><p>a</p>';
    expect(strip(html)).toBe('<iframe src="x"></iframe><p>a</p>');
  });

  it('handles empty input', () => {
    expect(stripSecretBlocks('')).toEqual({ html: '', removed: 0 });
  });
});

describe('prepareCopyHtml', () => {
  const REVEALED = 'JournalEntry.aaaaaaaaaaaaaaaa.JournalEntryPage.bbbbbbbbbbbbbbbb';
  const GM_PAGE = 'JournalEntry.cccccccccccccccc.JournalEntryPage.dddddddddddddddd';
  const keep = new Set([REVEALED]);
  const copy = (html: string): string => prepareCopyHtml(html, keep).html;

  it('strips secrets like stripSecretBlocks and counts them', () => {
    expect(
      prepareCopyHtml('<p>a</p><section class="secret"><p>b</p></section><!-- c -->', keep)
    ).toEqual({ html: '<p>a</p>', secretsRemoved: 1, embedsRemoved: 0, linksUnlinked: 0 });
  });

  it('drops every @Embed, in any case, with or without options and a label', () => {
    const result = prepareCopyHtml(
      `<p>A@Embed[${GM_PAGE}]B</p><p>@embed[uuid=${GM_PAGE} secrets=true caption="x"]{Label}</p>` +
        `<p>@EMBED[${REVEALED} inline]</p>`,
      keep
    );
    expect(result.html).toBe('<p>AB</p><p></p><p></p>');
    expect(result.embedsRemoved).toBe(3);
  });

  it('turns links to documents that are not revealed handouts into their label', () => {
    const result = prepareCopyHtml(
      `<p>@UUID[${GM_PAGE}]{the cellar} / @UUID[${GM_PAGE}#section]{deep} / ` +
        '@UUID[Actor.eeeeeeeeeeeeeeee] / @Actor[eeeeeeeeeeeeeeee]{Stranger} / ' +
        '@Compendium[world.adventure.JournalEntry.ffffffffffffffff] / @UUID[.dddddddddddddddd]</p>',
      keep
    );
    expect(result.html).toBe('<p>the cellar / deep /  / Stranger /  / </p>');
    expect(result.linksUnlinked).toBe(6);
  });

  it('keeps links to revealed handouts, labelled or not', () => {
    const html = `<p>@UUID[${REVEALED}]{the map} and @UUID[${REVEALED}]</p>`;
    expect(prepareCopyHtml(html, keep)).toEqual({
      html,
      secretsRemoved: 0,
      embedsRemoved: 0,
      linksUnlinked: 0,
    });
  });

  it('escapes a label that holds markup characters, and keeps the rest as it was', () => {
    expect(copy(`<p><em>x</em> @UUID[${GM_PAGE}]{a &lt;b&gt; &amp; c} [[/r 1d20]]</p>`)).toBe(
      '<p><em>x</em> a &lt;b&gt; &amp; c [[/r 1d20]]</p>'
    );
  });

  it('leaves attributes and @JournalEntryPage (not a Foundry link) alone', () => {
    const html = `<p title="@UUID[${GM_PAGE}]">@JournalEntryPage[x]</p>`;
    expect(copy(html)).toBe(html);
  });
});
