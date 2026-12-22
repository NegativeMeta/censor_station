export function rememberFrame(target, batch) {
  if (!batch.before.has(target)) batch.before.set(target, {
    status: target.status, trackingLost: target.trackingLost, count: target.detections.length,
  });
}

export function markTrackingFailed(target, batch) {
  rememberFrame(target, batch);
  target.trackingLost = { ...target.trackingLost, [batch.trackKey]: batch.id };
  if (target.status !== "approved" && target.status !== "rejected") target.status = "pending";
}

export function resolveTrackingLoss(target, trackKey) {
  if (!target.trackingLost?.[trackKey]) return;
  const unresolved = { ...target.trackingLost };
  delete unresolved[trackKey];
  if (Object.keys(unresolved).length) target.trackingLost = unresolved;
  else delete target.trackingLost;
}
export function collectSupersededTrackingLayers(paths, source) {
  const oldBatch = source.trackingId;
  const stale = [];
  for (const path of paths) {
    for (const target of path) {
      for (const layer of target.detections || []) {
        if (!layer.trackingId) continue;
        if (layer.trackingId === oldBatch || (source.trackKey && source.trackKey === layer.trackKey)) stale.push({ target, layer });
      }
    }
  }
  return stale;
}

export function removeSupersededTrackingLayers(staleLayers, batch) {
  const targetsWithNewLayers = new Set(batch.added.map((entry) => entry.target));
  for (const { target, layer } of staleLayers) {
    if (!targetsWithNewLayers.has(target)) continue;
    const index = target.detections.indexOf(layer);
    if (index < 0) continue;
    (batch.removed ??= []).push({ target, layer, index });
    target.detections.splice(index, 1);
    if (target.status === "edited" && !target.detections.length) target.status = "";
  }
}
export function undoLastPropagation(history, gifId) {
  const index = history.findLastIndex(batch => batch.gifId === gifId);
  if (index < 0) return;
  const [batch] = history.splice(index, 1);
  if (batch.passes) {
    for (const pass of batch.passes.slice().reverse()) undoLastPropagation([pass], gifId);
    return;
  }
  for (const { target } of batch.added) {
    target.detections = target.detections.filter(layer => layer.trackingId !== batch.id);
  }
  // Each removal shifted the following indices. Replay them in reverse order.
  for (const { target, layer, index } of (batch.removed || []).reverse()) {
    target.detections.splice(index, 0, layer);
  }
  for (const target of [...batch.added.map(entry => entry.target), ...batch.stopped]) {
    const before = batch.before.get(target);
    if (!before) continue;
    if (batch.trackKey) {
      resolveTrackingLoss(target, batch.trackKey);
      const oldLoss = before.trackingLost?.[batch.trackKey];
      if (oldLoss) target.trackingLost = { ...target.trackingLost, [batch.trackKey]: oldLoss };
    } else if (target.trackingLost === batch.id || !target.trackingLost) {
      if (before.trackingLost) target.trackingLost = before.trackingLost;
      else delete target.trackingLost;
    }
    if (target.status === "edited" || target.status === "pending") {
      target.status = target.detections.length > before.count ? "edited" : before.status;
    }
  }
}
