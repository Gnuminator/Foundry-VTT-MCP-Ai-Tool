import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PLAN_GONE_TAIL } from '@gnuminator/shared';

import { ApiError, errorText } from './api';
import {
  failCode,
  mayHaveApplied,
  needsConfirm,
  revealFailText,
  rewordMayHaveApplied,
  useGuardedTools,
  type GuardedTools,
} from './guarded';
import { COMBAT_KEY, SETTINGS_KEY, type CombatState } from './stream';

// The page reads its token from the URL at load; there is no page here.
vi.mock('./auth', () => ({ authHeaders: (): Record<string, string> => ({}) }));

describe('the fight after a write', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is read again after an Undo, so the strip does not keep the undone numbers', async () => {
    const names: string[] = [];
    // usage() looks on window; there is none here.
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', (_url: string, init: { body: string }) => {
      const { name } = JSON.parse(init.body) as { name: string };
      names.push(name);
      const result =
        name === 'get-combat-state'
          ? { active: true, round: 1, turn: 0, current: null, combatants: [] }
          : { changeId: 'u1' };
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result })));
    });
    const queryClient = new QueryClient();
    queryClient.setQueryData(SETTINGS_KEY, { gmActionsEnabled: true });
    let tools: GuardedTools | undefined;
    const Probe = (): null => {
      tools = useGuardedTools();
      return null;
    };
    renderToStaticMarkup(
      createElement(QueryClientProvider, { client: queryClient }, createElement(Probe))
    );

    await tools?.call('undo-change', { changeId: 'c2' }, { confirm: true });

    await vi.waitFor(() =>
      expect(queryClient.getQueryData<CombatState>(COMBAT_KEY)?.round).toBe(1)
    );
    expect(names).toEqual(['undo-change', 'get-combat-state']);
  });
});

describe('mayHaveApplied', () => {
  it('is false for a failure the dashboard threw before anything was sent', () => {
    expect(mayHaveApplied(new ApiError('Internal error', 500, 'internal'))).toBe(false);
  });

  it('is false for an ordinary tool refusal and a 4xx', () => {
    expect(mayHaveApplied(new ApiError('Not there.', 422, 'tool'))).toBe(false);
    expect(mayHaveApplied(new ApiError('Bad request', 400))).toBe(false);
  });

  it('is true for a timeout, a lost link, a bare 5xx and a network failure', () => {
    expect(mayHaveApplied(new ApiError('x', 502, 'timeout'))).toBe(true);
    expect(mayHaveApplied(new ApiError('x', 502, 'channel'))).toBe(true);
    expect(mayHaveApplied(new ApiError('x', 524))).toBe(true);
    expect(mayHaveApplied(new TypeError('Failed to fetch'))).toBe(true);
  });

  it('is true when the plan is gone but the change may have gone in', () => {
    const gone = new ApiError(`The plan is gone. ${PLAN_GONE_TAIL}`, 422, 'tool');
    expect(mayHaveApplied(gone)).toBe(true);
  });
});

describe('a lost answer from the bridge', () => {
  const direct =
    'use-item: no answer from Foundry in 30 s. The change may or may not have happened: check the chat log or the change list before trying again. [result-unknown]';

  it('counts as maybe applied for a direct write and for a plan apply', () => {
    expect(mayHaveApplied(new ApiError(direct, 422, 'tool'))).toBe(true);
    const apply =
      'The change may or may not have been applied in Foundry (no answer within 240 s). Check Foundry before planning it again.';
    expect(mayHaveApplied(new ApiError(apply, 422, 'tool'))).toBe(true);
  });

  it('does not show the code to the GM', () => {
    expect(errorText(new Error(direct))).not.toContain('result-unknown');
  });
});

describe('revealFailText', () => {
  it('calls a popup or notice with no answer unconfirmed, without the method name', () => {
    const lost = 'Query timeout: foundry-mcp-bridge.postHandoutNotice';
    expect(revealFailText('notice', lost)).toBe(
      'Revealed, but the chat notice is not confirmed: check the chat log.'
    );
    expect(revealFailText('popup', 'Connection closed')).toBe(
      'Revealed, but the popup is not confirmed: ask the players if they see it.'
    );
  });

  it('passes another error through in words for the GM', () => {
    expect(revealFailText('popup', 'No players')).toBe(
      'Revealed, but the popup failed: No players'
    );
    expect(
      revealFailText('notice', 'Query foundry-mcp-bridge.postHandoutNotice failed: chat is down')
    ).toBe('Revealed, but no chat notice: chat is down');
    expect(revealFailText('notice', undefined)).toBe('Revealed, but no chat notice.');
  });
});

describe('rewordMayHaveApplied', () => {
  it("swaps the plan-gone sentence for this call's own place to look, once", () => {
    const text = errorText(new Error(`That plan is gone. ${PLAN_GONE_TAIL}`));
    const hint = 'It may have applied; check the Tarokka drawer.';
    const out = rewordMayHaveApplied(text, hint);
    expect(out).toBe(`That plan is gone. ${hint}`);
    expect(out.match(/may have applied/g)).toHaveLength(1);
  });

  it('keeps the text after the swapped sentence', () => {
    expect(
      rewordMayHaveApplied('Foo. It may have applied; check X. Bar', 'Look at the feed.')
    ).toBe('Foo. Bar. Look at the feed.');
  });

  it('adds a stop to a text that has none', () => {
    expect(rewordMayHaveApplied('Nothing came back', 'Check it.')).toBe(
      'Nothing came back. Check it.'
    );
  });
});

describe('failCode', () => {
  it('is the kind, else the status, else network', () => {
    expect(failCode(new ApiError('x', 500, 'internal'))).toBe('internal');
    expect(failCode(new ApiError('x', 404))).toBe('404');
    expect(failCode(new Error('x'))).toBe('network');
  });
});

describe('needsConfirm', () => {
  const line = { title: 't', question: 'q', confirmLabel: 'c' };
  const opt = { confirmLine: line, skipConfirmWhenAutoApply: true };
  it('asks for a confirm line, a destructive plan and an unknown risk', () => {
    expect(needsConfirm({ risk: 'write' }, { confirmLine: line })).toBe(true);
    expect(needsConfirm({ risk: 'destructive' }, {})).toBe(true);
    expect(needsConfirm({}, {})).toBe(true);
    expect(needsConfirm({ risk: 'write' }, {})).toBe(false);
  });
  it('skips the question only for a write plan with autoApply and the opt-in', () => {
    expect(needsConfirm({ risk: 'write', autoApply: true }, opt)).toBe(false);
    expect(needsConfirm({ risk: 'write', autoApply: false }, opt)).toBe(true);
    expect(needsConfirm({ risk: 'write' }, opt)).toBe(true);
  });
  it('still asks without the opt-in, for a non-write plan, or with alwaysConfirm', () => {
    expect(needsConfirm({ risk: 'write', autoApply: true }, { confirmLine: line })).toBe(true);
    expect(needsConfirm({ risk: 'destructive', autoApply: true }, opt)).toBe(true);
    expect(needsConfirm({ autoApply: true }, opt)).toBe(true);
    expect(needsConfirm({ risk: 'write', autoApply: true }, { ...opt, alwaysConfirm: true })).toBe(
      true
    );
  });
});
