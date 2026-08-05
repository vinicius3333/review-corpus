import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_BUFFER = 64 * 1024 * 1024;
const RETRYABLE = /rate limit|secondary rate|abuse detection|502|503|504|timeout|ETIMEDOUT|ECONNRESET|EAI_AGAIN/i;

export class GhError extends Error {
  constructor(message, { stderr = '', retryable = false } = {}) {
    super(message);
    this.name = 'GhError';
    this.stderr = stderr;
    this.retryable = retryable;
  }
}

async function runGh(args) {
  try {
    const { stdout } = await execFileAsync('gh', args, { maxBuffer: MAX_BUFFER });
    return stdout;
  } catch (error) {
    const stderr = String(error.stderr || error.message || '');
    if (error.code === 'ENOENT') {
      throw new GhError('gh CLI not found. Install it from https://cli.github.com and run `gh auth login`.', {
        stderr,
      });
    }
    throw new GhError(`gh ${args[0]} failed: ${stderr.trim().split('\n')[0] || 'unknown error'}`, {
      stderr,
      retryable: RETRYABLE.test(stderr),
    });
  }
}

export async function assertGhReady() {
  await runGh(['auth', 'status']);
}

export async function graphql({ query, variables = {}, attempts = 5 }) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [key, value] of Object.entries(variables)) {
    if (value === null || value === undefined) continue;
    args.push(typeof value === 'string' ? '-f' : '-F', `${key}=${value}`);
  }

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const stdout = await runGh(args);
      const payload = JSON.parse(stdout);
      if (payload.errors?.length) {
        const message = payload.errors.map((entry) => entry.message).join('; ');
        throw new GhError(`GraphQL error: ${message}`, { retryable: RETRYABLE.test(message) });
      }
      return payload.data;
    } catch (error) {
      lastError = error;
      if (!(error instanceof GhError) || !error.retryable || attempt === attempts) throw error;
      const backoffSeconds = 2 ** attempt * 5;
      process.stderr.write(`  retry ${attempt}/${attempts - 1} in ${backoffSeconds}s — ${error.message}\n`);
      await new Promise((resolve) => setTimeout(resolve, backoffSeconds * 1000));
    }
  }
  throw lastError;
}

const BOT_LOGIN = /(\[bot\]$|^bot-|-bot$|^dependabot|^renovate|^copilot|^github-actions|^codecov|^sonar|^snyk|^coderabbit|^greptile|^gemini-code-assist)/i;

export function isBot({ login, type }) {
  if (!login) return true;
  if (type && type !== 'User') return true;
  return BOT_LOGIN.test(login);
}

export function actorOf(node) {
  return { login: node?.author?.login ?? null, type: node?.author?.__typename ?? null };
}
