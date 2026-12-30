import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { validateApplication, validateRepository } from './check-repository.mjs';

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'solutions-cards-ci-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  return root;
}

test('accepts relative links, encoded paths, accented and repeated headings', (t) => {
  const files = {
    'README.md': '[Plan](docs/my%20plan.md#reactivación)\n[Repeat](docs/my%20plan.md#reactivación-1)',
    'docs/my plan.md': '# Reactivación\n\n## Reactivación\n',
  };
  const root = fixture(t, files);
  assert.deepEqual(validateRepository(root, Object.keys(files)), []);
});

test('reports missing documents and missing fragments', (t) => {
  const root = fixture(t, { 'README.md': '# Start\n[Missing](gone.md)\n[Fragment](#absent)' });
  const errors = validateRepository(root, ['README.md']);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /missing local target/);
  assert.match(errors[1], /missing heading/);
});

test('rejects links outside the repository', (t) => {
  const root = fixture(t, { 'README.md': '[Outside](../outside.md)\n[Local](/home/private/file.md)' });
  assert.equal(validateRepository(root, ['README.md']).filter((e) => e.includes('leaves')).length, 2);
});

test('ignores fenced examples and external URLs', (t) => {
  const root = fixture(t, { 'README.md': '```md\n[Example](missing.md)\n```\n[Docs](https://example.com/page)' });
  assert.deepEqual(validateRepository(root, ['README.md']), []);
});

test('reports local credential paths but permits the environment template', (t) => {
  const files = { '.env.local': 'EXAMPLE=value', '.env.example': 'EXAMPLE=', '.secrets/local.json': '{}' };
  const root = fixture(t, files);
  assert.equal(validateRepository(root, Object.keys(files)).length, 2);
});

test('distinguishes an absent app from an incomplete application contract', (t) => {
  const root = fixture(t, {});
  assert.deepEqual(validateApplication(root), { present: false, errors: [] });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: { build: 'next build' } }));
  const result = validateApplication(root);
  assert.equal(result.present, true);
  assert.equal(result.errors.length, 4);
});

test('accepts the application contract only with scripts and lockfile', (t) => {
  const root = fixture(t, {
    'package.json': JSON.stringify({ scripts: {
      lint: 'eslint .', typecheck: 'tsc --noEmit', 'test:ci': 'node --test', build: 'next build',
    } }),
    'package-lock.json': '{}',
  });
  assert.deepEqual(validateApplication(root), { present: true, errors: [] });
});
