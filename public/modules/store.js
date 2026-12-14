// Central application state. The controller keeps using `state` directly while
// features are migrated; new code can subscribe through `store`.
const initialState = {
  files: [],
  current: -1,
  singleMode: false,
  inputHandle: null,
  outputHandle: null,
  selected: -1,
  defaultMode: "pixelate",
  brush: null,
  analysis: { active: false, current: 0, completed: 0, total: 0, stepFraction: 0, timer: null },
  optimizer: { files: [], current: -1, inputHandle: null, outputHandle: null, previewToken: 0 },
  gifs: new Map(),
  global: {
    enabled: false,
    mode: "pixelate",
    padding: 8,
    pixelFrequency: 100,
    pixelShape: "square",
    pixelIrregularity: 0,
    blurRadius: 10,
    blurPasses: 1,
    lineCount: 6,
    lineThickness: 8,
    lineAngle: -10,
    glowRadius: 20,
    glowStrength: 100,
    // Staged propagation: the current image previews instantly, the rest of
    // the queue follows in idle-time chunks so the UI never freezes.
    job: 0,
    queue: [],
  },
  queueSelection: new Set(),
  tracking: { available: false, server: false, active: false, cancel: false, gifId: null, frameKey: "", history: [] },
  interactiveTracking: { active: false, gifId: null, start: 0, end: 0, paintedThisGesture: false },
  playback: { active: false, timer: 0, token: 0, frames: [], index: 0, savedIndex: -1, savedSelected: -1 },
};

export function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    get state() { return state; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update(mutator, reason = "update") {
      const result = mutator(state);
      for (const listener of listeners) listener(state, reason);
      return result;
    },
    replace(next, reason = "replace") {
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, next);
      for (const listener of listeners) listener(state, reason);
      return state;
    },
  };
}

export const store = createStore(initialState);
export const state = store.state;
