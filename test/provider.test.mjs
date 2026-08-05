import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, ProviderError, extractJson, getProvider, mapWithLimit, runCli } from '../scripts/lib/provider.mjs';

test('extractJson reads a fenced block, a bare object, or prose around one', () => {
  assert.deepEqual(extractJson('```json\n{"rules":[]}\n```'), { rules: [] });
  assert.deepEqual(extractJson('{"rules":[{"rule":"x"}]}'), { rules: [{ rule: 'x' }] });
  assert.deepEqual(extractJson('Sure, here you go:\n{"ok":true}\nHope that helps.'), { ok: true });
  assert.deepEqual(extractJson('```\n{"nested":{"a":[1,2]}}\n```'), { nested: { a: [1, 2] } });
});

test('extractJson refuses to guess when there is no JSON', () => {
  assert.throws(() => extractJson('I could not complete that request.'), /parseable JSON/);
});

test('mapWithLimit keeps input order and respects the cap', () => {
  let running = 0;
  let peak = 0;
  const items = [40, 10, 30, 5, 20, 1];

  return mapWithLimit(items, 2, async (item) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, item));
    running -= 1;
    return item * 2;
  }).then((results) => {
    assert.deepEqual(results, [80, 20, 60, 10, 40, 2]);
    assert.ok(peak <= 2, `peak concurrency was ${peak}`);
  });
});

test('an unknown provider names the ones that exist', () => {
  assert.throws(() => getProvider('gpt5'), (error) => {
    assert.ok(error instanceof ProviderError);
    assert.match(error.message, /claude/);
    assert.match(error.message, /codex/);
    return true;
  });
  assert.equal(getProvider('claude'), PROVIDERS.claude);
});

test('a missing CLI says what to install instead of leaking execFile internals', async () => {
  await assert.rejects(runCli('review-corpus-no-such-cli', [], 'prompt'), (error) => {
    assert.ok(error instanceof ProviderError);
    assert.match(error.message, /is not on your PATH/);
    return true;
  });
});

test('a failing CLI reports its first line of stderr', async () => {
  await assert.rejects(runCli('/bin/sh', ['-c', 'echo "boom: no credentials" >&2; exit 3'], 'prompt'), (error) => {
    assert.ok(error instanceof ProviderError);
    assert.match(error.message, /boom: no credentials/);
    return true;
  });
});

test('the command provider pipes the prompt through a shell and needs its env var', async () => {
  delete process.env.REVIEW_PROVIDER_CMD;
  await assert.rejects(PROVIDERS.command.complete({ prompt: 'x' }), /REVIEW_PROVIDER_CMD/);

  process.env.REVIEW_PROVIDER_CMD = 'sed "s/ping/pong/"';
  try {
    const answer = await PROVIDERS.command.complete({ prompt: 'ping\n' });
    assert.equal(answer.trim(), 'pong');
  } finally {
    delete process.env.REVIEW_PROVIDER_CMD;
  }
});
