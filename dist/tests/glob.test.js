"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = require("node:test");
const glob_1 = require("../src/glob");
(0, node_test_1.test)('glob: double star matches across directories', () => {
    strict_1.default.equal((0, glob_1.matchGlob)('src/deep/nested/a.test.ts', '**/*.test.ts'), true);
    strict_1.default.equal((0, glob_1.matchGlob)('a.test.ts', '**/*.test.ts'), true);
    strict_1.default.equal((0, glob_1.matchGlob)('src/a.ts', '**/*.test.ts'), false);
});
(0, node_test_1.test)('glob: single star does not cross a slash', () => {
    strict_1.default.equal((0, glob_1.matchGlob)('src/a.ts', 'src/*.ts'), true);
    strict_1.default.equal((0, glob_1.matchGlob)('src/deep/a.ts', 'src/*.ts'), false);
});
(0, node_test_1.test)('glob: trailing double star matches the subtree', () => {
    strict_1.default.equal((0, glob_1.matchGlob)('src/deep/a.ts', 'src/**'), true);
    strict_1.default.equal((0, glob_1.matchGlob)('lib/a.ts', 'src/**'), false);
});
(0, node_test_1.test)('glob: a pattern without a slash matches the basename', () => {
    strict_1.default.equal((0, glob_1.matchGlob)('src/deep/util.spec.ts', '*.spec.ts'), true);
    strict_1.default.equal((0, glob_1.matchGlob)('dist/bundle.min.js', '*.min.js'), true);
});
(0, node_test_1.test)('glob: question mark matches one character', () => {
    strict_1.default.equal((0, glob_1.matchGlob)('src/a1.ts', 'src/a?.ts'), true);
    strict_1.default.equal((0, glob_1.matchGlob)('src/a12.ts', 'src/a?.ts'), false);
});
(0, node_test_1.test)('glob: regex special characters in paths are literal', () => {
    strict_1.default.equal((0, glob_1.matchGlob)('src/a+b.ts', 'src/a+b.ts'), true);
    const regex = (0, glob_1.globToRegExp)('src/[x].ts');
    strict_1.default.equal(regex.test('src/[x].ts'), true);
    strict_1.default.equal(regex.test('src/x.ts'), false);
});
(0, node_test_1.test)('glob: matchesAny and pathSelected honour negation and exclusion order', () => {
    strict_1.default.equal((0, glob_1.matchesAny)('src/a.ts', ['lib/**', 'src/**']), true);
    const options = { include: ['src/**', '!**/*.test.ts'], exclude: ['**/vendor/**'] };
    strict_1.default.equal((0, glob_1.pathSelected)('src/app.ts', options), true);
    strict_1.default.equal((0, glob_1.pathSelected)('src/app.test.ts', options), false);
    strict_1.default.equal((0, glob_1.pathSelected)('src/vendor/lib.ts', options), false);
    strict_1.default.equal((0, glob_1.pathSelected)('scripts/build.ts', options), false);
});
(0, node_test_1.test)('glob: an empty include list includes everything', () => {
    strict_1.default.equal((0, glob_1.pathSelected)('anything/at/all.ts', { exclude: [] }), true);
});
