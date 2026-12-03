import assert from 'node:assert/strict';
import { test } from 'node:test';
import { globToRegExp, matchGlob, matchesAny, pathSelected } from '../src/glob';

test('glob: double star matches across directories', () => {
  assert.equal(matchGlob('src/deep/nested/a.test.ts', '**/*.test.ts'), true);
  assert.equal(matchGlob('a.test.ts', '**/*.test.ts'), true);
  assert.equal(matchGlob('src/a.ts', '**/*.test.ts'), false);
});

test('glob: single star does not cross a slash', () => {
  assert.equal(matchGlob('src/a.ts', 'src/*.ts'), true);
  assert.equal(matchGlob('src/deep/a.ts', 'src/*.ts'), false);
});

test('glob: trailing double star matches the subtree', () => {
  assert.equal(matchGlob('src/deep/a.ts', 'src/**'), true);
  assert.equal(matchGlob('lib/a.ts', 'src/**'), false);
});

test('glob: a pattern without a slash matches the basename', () => {
  assert.equal(matchGlob('src/deep/util.spec.ts', '*.spec.ts'), true);
  assert.equal(matchGlob('dist/bundle.min.js', '*.min.js'), true);
});

test('glob: question mark matches one character', () => {
  assert.equal(matchGlob('src/a1.ts', 'src/a?.ts'), true);
  assert.equal(matchGlob('src/a12.ts', 'src/a?.ts'), false);
});

test('glob: regex special characters in paths are literal', () => {
  assert.equal(matchGlob('src/a+b.ts', 'src/a+b.ts'), true);
  const regex = globToRegExp('src/[x].ts');
  assert.equal(regex.test('src/[x].ts'), true);
  assert.equal(regex.test('src/x.ts'), false);
});

test('glob: matchesAny and pathSelected honour negation and exclusion order', () => {
  assert.equal(matchesAny('src/a.ts', ['lib/**', 'src/**']), true);

  const options = { include: ['src/**', '!**/*.test.ts'], exclude: ['**/vendor/**'] };
  assert.equal(pathSelected('src/app.ts', options), true);
  assert.equal(pathSelected('src/app.test.ts', options), false);
  assert.equal(pathSelected('src/vendor/lib.ts', options), false);
  assert.equal(pathSelected('scripts/build.ts', options), false);
});

test('glob: an empty include list includes everything', () => {
  assert.equal(pathSelected('anything/at/all.ts', { exclude: [] }), true);
});
