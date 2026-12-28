/** A whole number of rounds from 1 to 100, null when the request has none. */
export function validRounds(rounds: number | undefined): number | null {
  if (rounds === undefined) return null;
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 100) {
    throw new Error('rounds must be a whole number from 1 to 100');
  }
  return rounds;
}
