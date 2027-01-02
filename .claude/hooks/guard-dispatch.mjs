#!/usr/bin/env node
// Runs several hooks in one Node process (Claude Code hook, PreToolUse and PostToolUse):
//   node guard-dispatch.mjs <hook.mjs> <hook.mjs> ...
// Each hook file exports run(input), which returns the JSON it would print, or ''. The command line in
// .claude/settings.json is the one list of what runs. Every start of a process costs Defender time
// (vault note Research/Defender CPU 2026-12-27), and a shell call used to start eight.
//
// A hook that passes its timeout or dies lets the call through, and hooks that share a process would
// take each other with them. So the hooks run in a worker thread (not a process), one after another,
// each in its own try, and the main thread only waits, with a deadline under the hook's timeout:
//   - a guard-* hook that throws, is missing, or has not answered when the worker dies or the
//     deadline passes denies the call;
//   - the other hooks (context-stop, context-alert, warn-control-bytes) allow, as they always did.
// A guard file that is broken therefore stops every shell command; Edit and Write do not run through
// here, so the file can still be mended.
//
// Reads the hook payload (JSON) on stdin; prints one answer (deny beats ask beats allow) or nothing.

import { readFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

/** Under the hook's timeout of 20 s, and over the 8 s the Pi check gives its own child. */
export const DEADLINE_MS = 15_000;

const isGuard = file => /^guard-.*\.mjs$/.test(path.basename(file));
const RANK = { deny: 3, ask: 2, allow: 1 };

/** One answer from the outputs of all hooks; `failed` holds the guards that gave none. */
export function conclude(outputs, failed, eventName) {
  const parsed = [];
  for (const text of outputs) {
    if (!text) continue;
    try {
      parsed.push(JSON.parse(text));
    } catch {
      // not JSON: Claude Code ignores that from a single hook too
    }
  }
  if (failed.length && eventName !== 'PostToolUse') {
    parsed.push({
      hookSpecificOutput: {
        hookEventName: eventName || 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `Blocked by .claude/hooks/guard-dispatch.mjs: ${failed.join('; ')}. Nothing passes unchecked. If a guard file is broken, mend it with the Edit tool.`,
      },
    });
  }
  if (parsed.length === 0) return '';
  if (parsed.length === 1) return JSON.stringify(parsed[0]);

  const merged = {};
  const specific = {};
  const context = [];
  const messages = [];
  let reasons = [];
  let decision;
  for (const { hookSpecificOutput: h = {}, systemMessage, ...rest } of parsed) {
    Object.assign(merged, rest);
    if (systemMessage) messages.push(systemMessage);
    const { permissionDecision: d, permissionDecisionReason: why, additionalContext, ...other } = h;
    Object.assign(specific, other);
    if (additionalContext) context.push(additionalContext);
    if (!d) continue;
    if (!decision || RANK[d] > RANK[decision]) {
      decision = d;
      reasons = [];
    }
    if (d === decision && why) reasons.push(why);
  }
  if (decision) {
    specific.permissionDecision = decision;
    specific.permissionDecisionReason = reasons.join('\n');
  }
  if (context.length) specific.additionalContext = context.join('\n');
  if (Object.keys(specific).length) merged.hookSpecificOutput = specific;
  if (messages.length) merged.systemMessage = messages.join(' ');
  return JSON.stringify(merged);
}

/** Never empty, so that it reads as a reason (an error may carry no message). */
const why = err => String(err?.message || err || 'an error').slice(0, 200);

async function work({ files, input }) {
  for (const [index, file] of files.entries()) {
    try {
      const hook = await import(pathToFileURL(path.resolve(file)).href);
      parentPort.postMessage({ index, out: String((await hook.run(input)) || '') });
    } catch (err) {
      parentPort.postMessage({ index, error: why(err) });
    }
  }
}

/** Runs the hooks on the payload and calls `done(answer)` once, whatever the hooks do. */
export function dispatch(files, input, done, deadlineMs = DEADLINE_MS) {
  const results = [];
  let finished = false;
  let timer;
  let worker;
  const finish = cause => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    // stops a hook that still runs, without waiting for it
    void worker?.terminate();
    const failed = [];
    files.forEach((file, i) => {
      if (!isGuard(file)) return;
      const r = results[i];
      if (typeof r?.out === 'string') return; // it answered
      failed.push(`${path.basename(file)} did not finish (${r?.error ?? cause})`);
    });
    done(
      conclude(
        results.map(r => r?.out),
        failed,
        input?.hook_event_name
      )
    );
  };
  try {
    worker = new Worker(fileURLToPath(import.meta.url), { workerData: { files, input } });
    worker.on('message', m => (results[m.index] = m));
    worker.on('error', err => finish(why(err)));
    worker.on('exit', () => finish('the check stopped'));
    timer = setTimeout(() => finish(`over ${deadlineMs} ms`), deadlineMs);
  } catch (err) {
    finish(why(err));
  }
}

function main() {
  const files = process.argv.slice(2);
  // outside the try: a failed read ends the process with an error, and onFailure blocks the call
  const raw = readFileSync(0, 'utf8');
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return; // not a payload we understand: allow, as every hook does
  }
  dispatch(files, input, answer => {
    // process.exit: a worker that hangs must not keep the answer waiting
    try {
      if (answer) writeSync(1, `${answer}\n`);
    } catch {
      // a closed pipe: nobody is waiting
      process.exit(2);
    }
    process.exit(0);
  });
}

if (!isMainThread && workerData?.files) {
  await work(workerData);
} else if (
  isMainThread &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
