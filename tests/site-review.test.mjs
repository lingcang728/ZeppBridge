import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderReviewPage } from '../scripts/site/review.mjs';

const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('the year-in-review page shares its own card and nothing of the home page', () => {
  const html = renderReviewPage(index);
  assert.match(html, /<title>Your year in Amazfit data/);
  assert.match(html, /property="og:url" content="https:\/\/zeppbridge\.com\/year-in-review"/);
  assert.match(html, /rel="canonical" href="https:\/\/zeppbridge\.com\/year-in-review"/);
  assert.equal(html.match(/year-in-review-cover\.png/g).length, 2);
  assert.doesNotMatch(html, /og-cover\.png|Your own archive/);
});

test('a home page without the expected tags fails loudly', () => {
  assert.throws(() => renderReviewPage('<head></head>'));
});
