/**
 * Where a propagation that stopped on a frame should restart.
 *
 * The tracker stops on the frame where the scene broke, and that frame is the
 * worst possible seed: when it is a one-frame flash (an exposure spike, a
 * white frame) the next frame looks like a cut to the tracker, so repainting
 * the flash and pressing start can never propagate. When the frames on both
 * sides of the break still show the same scene, the change was transient and
 * the run restarts on the clean frame after it.
 *
 * Signatures and the scene comparison are injected so this stays pure: the
 * caller owns the frames and the engine owns the thresholds.
 */
export function pickResumeFrame({ index, length, before, here, after, sameScene }) {
  if (!Number.isInteger(index) || index <= 0 || index >= length - 1) return index;
  if (!before || !here || !after || typeof sameScene !== "function") return index;
  // A cut keeps the change: the neighbours differ from each other. A flash
  // does not: frame n-1 and n+1 still match while n matches neither.
  if (sameScene(before, after) && !sameScene(before, here) && !sameScene(here, after)) return index + 1;
  return index;
}
