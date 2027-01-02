// The model ids the project's sessions run on. This is the one place: guard-model.mjs,
// scripts/merge-runner/release-ready.mjs and the tests read it, and a test refuses another id in
// hooks, agents, skills or scripts. A new model version is changed here.
export const MODEL_IDS = Object.freeze({
  sonnet: 'claude-sonnet-5-6',
  opus: 'claude-opus-5-6',
  haiku: 'claude-haiku-5-5',
  fable: 'claude-fable-5-2',
});

/** A current id, also with a context suffix (`[1m]`) or a date stamp. */
export const isCurrentModel = (/** @type {string} */ id) =>
  Object.values(MODEL_IDS).includes(
    String(id)
      .trim()
      .replace(/\[1m\]$/i, '')
      .replace(/-\d{8}$/, '')
  );
