import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function withoutFences(text) {
  return text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '');
}

function headingIds(text) {
  const used = new Set();
  for (const match of withoutFences(text).matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
    const base = match[1].toLowerCase().replace(/[`*_]/g, '')
      .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/\s/g, '-');
    let id = base;
    for (let index = 1; used.has(id); index += 1) id = `${base}-${index}`;
    used.add(id);
  }
  return used;
}

export function validateRepository(root, files) {
  const errors = [];
  for (const name of files) {
    const parts = name.split('/');
    const basename = parts.at(-1);
    if (parts.some((part) => ['.secrets', '.aws', '.azure'].includes(part))
        || basename === 'amplify.local.json'
        || (basename.startsWith('.env') && basename !== '.env.example')) {
      errors.push(`${name}: local configuration or credentials must not be committed`);
    }
    if (!name.endsWith('.md')) continue;
    const file = resolve(root, name);
    const content = withoutFences(readFileSync(file, 'utf8'));
    for (const match of content.matchAll(/!?\[[^\]\n]*\]\(([^)\n]+)\)/g)) {
      let target = match[1].trim();
      if (/^(https?:|mailto:)/i.test(target)) continue;
      if (/^[a-z][a-z\d+.-]*:/i.test(target)) {
        errors.push(`${name}: unsupported link protocol`);
        continue;
      }
      if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
      const separator = target.indexOf('#');
      const path = separator < 0 ? target : target.slice(0, separator);
      const fragment = separator < 0 ? '' : target.slice(separator + 1);
      let decoded;
      let anchor;
      try {
        decoded = decodeURIComponent(path);
        anchor = decodeURIComponent(fragment);
      } catch {
        errors.push(`${name}: invalid URL encoding in ${target}`);
        continue;
      }
      const destination = path ? resolve(dirname(file), decoded) : file;
      const fromRoot = relative(root, destination);
      if (isAbsolute(decoded) || fromRoot === '..' || fromRoot.startsWith('../')) {
        errors.push(`${name}: link leaves the repository: ${target}`);
      } else if (!existsSync(destination)) {
        errors.push(`${name}: missing local target: ${target}`);
      } else if (anchor && destination.endsWith('.md')
          && !headingIds(readFileSync(destination, 'utf8')).has(anchor)) {
        errors.push(`${name}: missing heading: ${target}`);
      }
    }
  }
  return errors;
}

export function validateApplication(root) {
  const manifest = resolve(root, 'package.json');
  if (!existsSync(manifest)) return { present: false, errors: [] };
  const errors = [];
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  } catch {
    return { present: true, errors: ['package.json is not valid JSON'] };
  }
  for (const script of ['lint', 'typecheck', 'test:ci', 'build']) {
    if (typeof pkg.scripts?.[script] !== 'string' || !pkg.scripts[script].trim()) {
      errors.push(`package.json: define the ${script} script for application CI`);
    }
  }
  if (!existsSync(resolve(root, 'package-lock.json'))) {
    errors.push('Commit package-lock.json so GitHub Actions can run npm ci');
  }
  return { present: true, errors };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const root = process.cwd();
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
    cwd: root, encoding: 'utf8',
  }).split('\0').filter(Boolean);
  const app = validateApplication(root);
  const errors = [...validateRepository(root, files), ...app.errors];
  if (errors.length) {
    for (const error of errors) process.stderr.write(`${error}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`Repository checks passed for ${files.length} files.\n`);
    process.stdout.write(app.present
      ? 'Application CI contract found; lint, types, tests and build must run in Actions.\n'
      : 'Application not initialized: application tests and build are not run.\n');
  }
}
