// Run one layer at a time so concurrent SAM passes cannot share a memory bank.
// A protected contour splits the path and becomes the seed for what follows.
export function trackingPlan(item, sources, paths) {
  const passes = [];
  for (const source of sources) {
    source.trackKey ??= crypto.randomUUID();
    for (const path of paths) {
      let pass = { item, source, targets: [] };
      for (const target of path) {
        const anchor = target.detections.find(layer =>
          layer.trackKey === source.trackKey && (layer.keyframe || !layer.trackingId));
        if (anchor) {
          if (pass.targets.length) passes.push(pass);
          pass = { item: target, source: anchor, targets: [] };
        } else {
          pass.targets.push(target);
        }
      }
      if (pass.targets.length) passes.push(pass);
    }
  }
  return passes;
}
