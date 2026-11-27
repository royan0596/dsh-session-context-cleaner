import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmJson } from './npm.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const required = [
  'package.json', 'index.js', 'client.js', 'context.js', 'transcript.js',
  'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json',
  'README.md', 'README.en.md', 'CHANGELOG.md', 'LICENSE',
  'test/client.test.js', 'test/native.test.cjs', 'test/scope.test.cjs', 'test/smoke.test.js',
  'scripts/check-package.mjs', 'scripts/pack-release.mjs', 'scripts/run-native.cjs', 'scripts/npm.mjs',
];

export function validatePackage(info) {
  assert.equal(info.name, '@local/dsh-session-context-cleaner');
  assert.equal(info.version, pkg.version);
  const files = new Set(info.files.map(file => file.path));
  for (const path of required) assert.ok(files.has(path), `Missing distribution file: ${path}`);
  for (const path of files) {
    assert.ok(required.includes(path), `Unexpected distribution file: ${path}`);
    assert.ok(!/(^|\/)(node_modules|\.git|\.env|dist|\.cleaner-test-runs)(\/|$)|\.(tgz|log|jsonl)$/.test(path), `Private/generated file in package: ${path}`);
  }
  assert.equal(pkg.engines.dsh, '0.2.2-rc.5');
  assert.equal(pkg.license, 'MIT');
  for (const locale of ['en', 'zh']) {
    const data = JSON.parse(readFileSync(resolve(root, 'locale', locale + '.json'), 'utf8'));
    assert.ok(data.meta.title && data.meta.description);
  }
  console.log(`Package contents verified: ${info.name}@${info.version}; ${files.size} files.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  validatePackage(npmJson(['pack', '--dry-run', '--json', '--ignore-scripts'], root)[0]);
}
