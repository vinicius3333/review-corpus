// Adapters for coding-agent CLIs used as one-shot extractors.
// Every adapter takes a prompt on stdin and returns the model's final text.

import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const RUN_OPTIONS = { maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60 * 1000 };

const INSTALL_HINT = {
  claude: 'Install Claude Code: https://claude.com/claude-code',
  codex: 'Install the Codex CLI: https://developers.openai.com/codex/cli',
};

export class ProviderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProviderError';
  }
}

export async function runCli(command, args, prompt) {
  const child = execFileAsync(command, args, RUN_OPTIONS);
  // A command that never starts leaves nobody reading stdin; swallow the write error so the
  // spawn failure below is what surfaces.
  child.child.stdin.on('error', () => {});
  child.child.stdin.end(prompt);
  try {
    const { stdout } = await child;
    return stdout;
  } catch (error) {
    if (error.code === 'ENOENT') {
      const hint = INSTALL_HINT[command] ?? 'Install it, or use --provider command with REVIEW_PROVIDER_CMD.';
      throw new ProviderError(`${command} is not on your PATH. ${hint}`);
    }
    if (error.killed || error.signal) {
      throw new ProviderError(`${command} was killed after ${RUN_OPTIONS.timeout / 60000} minutes.`);
    }
    const detail = String(error.stderr || error.message || '').trim().split('\n')[0];
    throw new ProviderError(`${command} failed: ${detail || 'unknown error'}`);
  }
}

const run = runCli;

export const PROVIDERS = {
  claude: {
    defaultModel: 'sonnet',
    async complete({ prompt, model }) {
      const args = ['-p', '--output-format', 'text'];
      if (model) args.push('--model', model);
      return run('claude', args, prompt);
    },
  },
  codex: {
    defaultModel: null,
    async complete({ prompt, model }) {
      const dir = mkdtempSync(resolve(tmpdir(), 'review-corpus-'));
      const outFile = resolve(dir, 'last-message.txt');
      const args = ['exec', '--skip-git-repo-check', '-s', 'read-only', '-o', outFile];
      if (model) args.push('-m', model);
      args.push('-');
      try {
        await run('codex', args, prompt);
        return readFileSync(outFile, 'utf8');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  },
  command: {
    defaultModel: null,
    async complete({ prompt }) {
      const template = process.env.REVIEW_PROVIDER_CMD;
      if (!template) {
        throw new ProviderError('--provider command requires REVIEW_PROVIDER_CMD (a shell command reading stdin).');
      }
      return run('/bin/sh', ['-c', template], prompt);
    },
  },
};

export function getProvider(name) {
  const provider = PROVIDERS[name];
  if (!provider) {
    throw new ProviderError(`Unknown provider "${name}". Available: ${Object.keys(PROVIDERS).join(', ')}.`);
  }
  return provider;
}

const FENCE = /```(?:json)?\s*([\s\S]*?)```/;

export function extractJson(text) {
  const candidates = [];
  const fenced = FENCE.exec(text);
  if (fenced) candidates.push(fenced[1]);
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1));
  candidates.push(text);
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate.trim());
    } catch {
      continue;
    }
  }
  throw new Error('Provider did not return parseable JSON.');
}

export async function mapWithLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}
