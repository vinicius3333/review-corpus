import { parseArgs } from 'node:util';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

export function parseCliArgs({ options, usage }) {
  let parsed;
  try {
    parsed = parseArgs({ options: { help: { type: 'boolean' }, ...options }, allowPositionals: false });
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage}\n`);
    process.exit(2);
  }
  if (parsed.values.help) {
    process.stdout.write(`${usage}\n`);
    process.exit(0);
  }
  return parsed.values;
}

export function splitRepo(repo) {
  const match = /^([^/\s]+)\/([^/\s]+)$/.exec(repo ?? '');
  if (!match) {
    process.stderr.write('--repo must look like owner/name (for example: facebook/react)\n');
    process.exit(2);
  }
  return { owner: match[1], name: match[2] };
}

export function corpusPaths({ dataDir = 'data', owner, name }) {
  const root = resolve(process.cwd(), dataDir, `${owner}__${name}`);
  const paths = {
    root,
    raw: resolve(root, 'raw'),
    report: resolve(root, 'report'),
    prs: resolve(root, 'raw', 'prs.jsonl'),
    comments: resolve(root, 'raw', 'comments.jsonl'),
    reviews: resolve(root, 'raw', 'reviews.jsonl'),
    state: resolve(root, 'raw', 'state.json'),
  };
  mkdirSync(paths.raw, { recursive: true });
  mkdirSync(paths.report, { recursive: true });
  return paths;
}

export function formatInteger(value) {
  return new Intl.NumberFormat('en-US').format(value);
}
