/**
 * Tiny glob matcher (no dependencies).
 *
 * Supported: `*` (any characters except "/"), `?` (one character except "/"),
 * `**` (any number of path segments). A pattern without "/" is matched against
 * the basename, like .gitignore. A leading "!" negates the pattern; negation is
 * interpreted by the caller (see pathSelected).
 */

function escapeRegExpChar(char: string): string {
  return char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

export function globToRegExp(glob: string): RegExp {
  const normalized = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  const segments = normalized.split('/');
  let pattern = '';
  segments.forEach((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === '**') {
      pattern += last ? '.*' : '(?:[^/]+/)*';
      return;
    }
    let part = '';
    for (const char of segment) {
      if (char === '*') part += '[^/]*';
      else if (char === '?') part += '[^/]';
      else part += escapeRegExpChar(char);
    }
    pattern += part + (last ? '' : '/');
  });
  return new RegExp(`^${pattern}$`);
}

export function normalizePath(filePath: string): string {
  return filePath
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

export function matchGlob(filePath: string, glob: string): boolean {
  const target = normalizePath(filePath);
  const pattern = glob.startsWith('!') ? glob.slice(1) : glob;
  if (!pattern) return false;
  const regex = globToRegExp(pattern);
  if (regex.test(target)) return true;
  // A pattern without a slash also matches the basename anywhere in the tree.
  if (!pattern.includes('/')) {
    const base = target.slice(target.lastIndexOf('/') + 1);
    return regex.test(base);
  }
  return false;
}

export function matchesAny(filePath: string, globs: readonly string[]): boolean {
  return globs.some((glob) => matchGlob(filePath, glob));
}

/**
 * Applies include/exclude lists. Include semantics: an empty list includes
 * everything; otherwise the file must match at least one positive pattern and
 * no leading-"!" pattern. Exclude patterns win over include patterns.
 */
export function pathSelected(
  filePath: string,
  options: { include?: readonly string[]; exclude?: readonly string[] } = {},
): boolean {
  const include = options.include ?? [];
  const exclude = options.exclude ?? [];

  if (include.length > 0) {
    let included = false;
    for (const pattern of include) {
      if (pattern.startsWith('!')) {
        if (matchGlob(filePath, pattern)) return false;
      } else if (matchGlob(filePath, pattern)) {
        included = true;
      }
    }
    if (!included) return false;
  }

  for (const pattern of exclude) {
    if (pattern.startsWith('!')) {
      if (matchGlob(filePath, pattern)) return true;
      continue;
    }
    if (matchGlob(filePath, pattern)) return false;
  }
  return true;
}
