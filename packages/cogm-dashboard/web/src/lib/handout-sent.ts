// Who a handout popup reached, as far as Foundry can say today: the popup goes only to players
// who are connected at that moment, so name the ones who were not. The users come from
// list-ref-choices (kind "user"), whose detail ends in "online" or "offline".
export interface UserChoice {
  id: string;
  name: string;
  detail?: string | undefined;
}

/** "A", "A and B", "A, B and C". */
function names(list: readonly string[]): string {
  return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/**
 * The toast after "Show it now". `users`: the players it was for (empty: every player).
 * `noticed`: whether the chat line was posted, which waits for those not connected.
 */
export function handoutSentText(
  choices: readonly UserChoice[],
  users: readonly string[],
  noticed: boolean
): { text: string; missed: boolean } {
  const audience = users.length > 0 ? choices.filter(c => users.includes(c.id)) : choices;
  const online = audience.filter(c => /\bonline\b/.test(c.detail ?? '')).map(c => c.name);
  const offline = audience.filter(c => !/\bonline\b/.test(c.detail ?? '')).map(c => c.name);
  const sent = online.length > 0 ? `Sent to ${names(online)}.` : 'No player was connected.';
  if (offline.length === 0) return { text: sent, missed: false };
  const later = noticed ? ' The chat line waits for them.' : '';
  return { text: `${sent} Not connected: ${names(offline)}.${later}`, missed: true };
}
