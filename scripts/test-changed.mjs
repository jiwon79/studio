/** `pnpm test`: run only the tests related to what this branch changed.
 *
 * Changed means different from where the branch left origin/main, including
 * uncommitted and new files. Vitest follows imports from there, but tests also
 * read pages, fonts and photos by path. Those paths are taken from the source.
 *
 *   pnpm test                 tests related to the changes
 *   pnpm test pages/cursive   every test in a folder, like `vitest run`
 *   pnpm test:all             every test
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** These can change the result of any test. */
const affectsEverything = /^(package\.json|pnpm-lock\.yaml|tsconfig\.json|vitest\.config\.ts)$/;
/** Never imported by a test, and sometimes changed by the thousand. */
const media = /\.(avif|bin|blend|glb|jpe?g|mp[34]|m4a|otf|png|ttf|webp|woff2?)$/;

/** @param {string} text @returns {string} */
const escape = text => text.replace(/[.*+?^$()[\]{}|\\]/g, '\\$&');

/** Patterns for the repository paths written in a source file: './index.html',
 * `./assets/${folder}/` or 'pages/a/b.json'. A folder covers what is inside it.
 * @param {string} file @param {string} source @returns {RegExp[]} */
export function pathsReadBy(file, source) {
  const literals = [...source.matchAll(/(['"`])((?:\.\.?|pages|scripts|docs|common|public)\/[^'"`\n]*|\.\.?)\1/g)].map(match => match[2]);
  return literals.map(literal => {
    const path = posix.normalize(literal.startsWith('.') ? posix.join(posix.dirname(file), literal) : literal).replace(/\/$/, '');
    return new RegExp(`^${path.split(/\$\{[^}]*\}/).map(escape).join('[^/]+')}(/|$)`);
  });
}

/** Files to trace imports from, or 'all'.
 * @param {string[]} changed repository paths
 * @param {Map<string, string>} readers sources that read files by path
 * @returns {string[] | 'all'} */
export function filesToTrace(changed, readers) {
  if (changed.some(file => affectsEverything.test(file))) return 'all';
  const reading = [...readers].filter(([file, source]) => {
    const patterns = pathsReadBy(file, source);
    return changed.some(path => patterns.some(pattern => pattern.test(path)));
  }).map(([file]) => file);
  return [...new Set([...changed.filter(file => !media.test(file)), ...reading])];
}

/** @param {string[]} args @returns {string} */
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
/** @param {string[]} args @returns {string[]} */
const list = (...args) => git(...args).split('\0').filter(Boolean);

export function changedFiles() {
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  // Both names of a renamed file count as changed.
  return [...new Set([...list('diff', '--name-only', '--no-renames', '-z', base), ...list('ls-files', '--others', '--exclude-standard', '-z')])];
}

export function readersByPath() {
  const sources = list('ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'common', 'docs', 'pages', 'scripts')
    .filter(file => /\.(ts|mjs)$/.test(file));
  /** @type {Map<string, string>} */
  const readers = new Map();
  for (const file of sources) {
    let source;
    try { source = readFileSync(resolve(root, file), 'utf8'); } catch { continue; } // Deleted but not committed.
    if (/from ['"](node:)?(fs|fs\/promises|child_process)['"]/.test(source)) readers.set(file, source);
  }
  return readers;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const changed = args.length ? [] : changedFiles();
  const files = args.length ? 'all' : filesToTrace(changed, readersByPath());
  if (files !== 'all' && !files.length) {
    console.log('No changes since origin/main, so there is nothing to test. Run every test with: pnpm test:all');
  } else if (files === 'all') {
    if (!args.length) console.log('Shared test settings or packages changed: running every test.');
    process.exitCode = spawnSync('pnpm', ['exec', 'vitest', 'run', ...args], { cwd: root, stdio: 'inherit' }).status ?? 1;
  } else {
    console.log(`Testing what ${changed.length} changed ${changed.length === 1 ? 'file' : 'files'} can affect. Run every test with: pnpm test:all`);
    const { startVitest } = await import('vitest/node');
    const vitest = await startVitest('test', [], { root, run: true, related: files.map(file => resolve(root, file)), passWithNoTests: true });
    await vitest.close();
  }
}
