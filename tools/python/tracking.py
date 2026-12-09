"""Track a censorship layer between two animation frames.

Hybrid CPU tracker. Candidate motion fields:

- ``affine``: sparse Lucas-Kanade with RANSAC partial affine, ECC fallback.
- ``dense``: DIS optical flow (Farneback fallback), heavily smoothed.
- ``hybrid``: affine plus the dense residual on the aligned pair, which keeps
  the global camera motion exact while still following non-rigid movement.
- ``anchor-*``: the same pipeline measured from an optional anchor frame, used
  to recover drift accumulated over long chains. ``anchor-guided`` fits a
  similarity from the anchor outline to the chained hint before refining, and
  ``anchor-snap`` fits the anchor outline to strong edges in the target frame.

Every candidate is scored by warping its source frame (and the source mask)
into the target frame, then measuring masked normalized cross correlation.
The score is compared against the identity baseline, so a candidate that
explains real motion beats a mask that merely sits on static background.

Everything runs on CPU: no OpenCL, CUDA or detector inference is used here. The
candidate residuals and the scoring passes run on a small thread pool, because
each one is an independent OpenCV call and OpenCV releases the GIL.

Tuning knobs (environment variables, mostly for benchmarks):
``CENSOR_TRACK_WORKERS`` pool size (default: cores - 1, capped at 8) and
``CENSOR_TRACK_CV_THREADS`` OpenCV's own worker count (default 1, since the pool
already saturates the cores).
"""

from __future__ import annotations

import copy
import math
import os
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

from .protocol import serve

WORK_WIDTH = 720           # sparse/ECC matching resolution
DENSE_WIDTH = 320          # DIS resolution before upsampling
POLYGON_SAMPLES = 96       # outline points rebuilt after deformation
CONFIDENCE_GATE = 0.45     # accumulated confidence required to keep tracking
NCC_GATE = 0.5             # minimum masked correlation for a usable frame
MASK_RATIO_MIN = 0.35      # reject candidates that collapse the mask
IDENTITY_PRIOR = 0.02      # small preference for not moving when tied
FRAME_CHANGE_GATE = 0.70   # 1 - global NCC; above this the scene was replaced
RIGID_MOTION_PERCENTILE = 55  # points above this share of motion drive the fit
COHERENCE_LIMIT = 0.60        # uniform motion keeps the raw field
FORCE_RIGID = True            # dense fields are always rigidified
AREA_TOLERANCE_MIN = 0.85     # mask may shrink to 85% of what the user drew
AREA_TOLERANCE_MAX = 1.15     # ...and grow to 115%, never beyond
FLAT_STD = 6.0             # below this the colour term carries no information
APPEARANCE_SIDE = 128      # template budget in working pixels
APPEARANCE_MARGIN = 0.25   # context ring added around the layer box
APPEARANCE_SEARCH = 0.55   # search radius as a fraction of the template
APPEARANCE_SCALES = (0.92, 0.96, 1.0, 1.04, 1.08)
APPEARANCE_ZOOM_MARGIN = 0.04  # extra score a non-unit zoom needs to be believed
APPEARANCE_MIN_SCORE = 0.4


class Frame:
    """A frame at full and working resolution, in grey and colour."""

    def __init__(self, path):
        image = cv2.imread(path, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("No se pudo leer un frame para el tracking.")
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        self.full = gray
        self.height, self.width = gray.shape
        self.scale = min(1.0, WORK_WIDTH / max(self.width, self.height))
        if self.scale < 1.0:
            size = (max(8, round(self.width * self.scale)), max(8, round(self.height * self.scale)))
            self.small = cv2.resize(gray, size, interpolation=cv2.INTER_AREA)
            self.color = cv2.resize(image, size, interpolation=cv2.INTER_AREA)
        else:
            self.small = gray.copy()
            self.color = image.copy()
        self._edges = None

    @property
    def edges(self):
        """Gradient magnitude. Line art is the only reliable signal on flat skin."""
        if self._edges is None:
            gx = cv2.Sobel(self.small, cv2.CV_32F, 1, 0, ksize=3)
            gy = cv2.Sobel(self.small, cv2.CV_32F, 0, 1, ksize=3)
            self._edges = cv2.magnitude(gx, gy)
        return self._edges


def rasterize(layer, width, height):
    """Rasterize a layer's polygon and brush dabs into a uint8 mask."""
    mask = np.zeros((height, width), np.uint8)
    polygon = np.asarray(layer.get("polygon") or [], dtype=np.float32)
    if not layer.get("manualBlank") and len(polygon) >= 3:
        cv2.fillPoly(mask, [np.round(polygon).astype(np.int32)], 255)
    for edit in layer.get("brushEdits") or []:
        cv2.circle(mask, (int(round(edit["x"])), int(round(edit["y"]))),
                   max(1, int(round(edit.get("radius", 1)))),
                   0 if edit.get("mode") == "erase" else 255, -1)
    return mask


def resample_ring(points, count):
    """Distribute points uniformly along a closed polygon by arc length."""
    ring = np.asarray(points, dtype=np.float32)
    if len(ring) < 2:
        return ring.reshape(-1, 2)
    closed = np.vstack([ring, ring[:1]])
    lengths = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    total = float(lengths.sum())
    if total <= 1e-6:
        return np.repeat(ring[:1], count, axis=0)
    cumulative = np.concatenate([[0.0], np.cumsum(lengths)])
    targets = np.linspace(0.0, total, count, endpoint=False)
    result = np.empty((count, 2), np.float32)
    for index, distance in enumerate(targets):
        segment = int(np.searchsorted(cumulative, distance, side="right") - 1)
        segment = min(max(segment, 0), len(lengths) - 1)
        span = lengths[segment] or 1.0
        ratio = (distance - cumulative[segment]) / span
        result[index] = closed[segment] + (closed[segment + 1] - closed[segment]) * ratio
    return result


def _grid(height: int, width: int):
    """Cached pixel-centre grid: rebuilding it per call dominated the runtime."""
    key = (height, width)
    cached = _GRIDS.get(key)
    if cached is None:
        if len(_GRIDS) > 8:
            _GRIDS.clear()
        cached = np.meshgrid(np.arange(width, dtype=np.float32),
                             np.arange(height, dtype=np.float32))
        _GRIDS[key] = cached
    return cached


_GRIDS: dict[tuple[int, int], tuple[np.ndarray, np.ndarray]] = {}


def sample_flow(flow, points):
    """Bilinearly sample a dense displacement field at fractional points."""
    height, width = flow.shape[:2]
    points = np.asarray(points, dtype=np.float32).reshape(-1, 2)
    map_x = np.clip(points[:, 0], 0, width - 1.001).reshape(1, -1)
    map_y = np.clip(points[:, 1], 0, height - 1.001).reshape(1, -1)
    dx = cv2.remap(flow[..., 0], map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    dy = cv2.remap(flow[..., 1], map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return np.stack([dx.reshape(-1), dy.reshape(-1)], axis=-1)


def warp(image, field, border=cv2.BORDER_REPLICATE, border_value=0):
    """Warp an image or mask into the target frame of a forward flow field."""
    height, width = image.shape[:2]
    grid_x, grid_y = _grid(height, width)
    return cv2.remap(image, grid_x - field[..., 0], grid_y - field[..., 1],
                     cv2.INTER_LINEAR, borderMode=border, borderValue=border_value)


def compose_fields(base, residual):
    """Compose base motion with a residual measured in base-aligned coords."""
    height, width = base.shape[:2]
    grid_x, grid_y = _grid(height, width)
    map_x = grid_x + base[..., 0]
    map_y = grid_y + base[..., 1]
    dx = cv2.remap(residual[..., 0], map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    dy = cv2.remap(residual[..., 1], map_x, map_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return base + np.stack([dx, dy], axis=-1)


def normalized_correlation(a, b, region):
    """Masked, zero-mean normalized cross correlation."""
    values = region.astype(bool)
    if int(values.sum()) < 64:
        return -1.0
    left = a[values].astype(np.float32)
    right = b[values].astype(np.float32)
    left -= left.mean()
    right -= right.mean()
    denominator = float(np.sqrt((left * left).sum() * (right * right).sum()))
    if denominator <= 1e-6:
        flat_left = float(np.abs(left).max()) < 1e-3
        flat_right = float(np.abs(right).max()) < 1e-3
        return 1.0 if flat_left and flat_right else 0.0
    return float((left * right).sum() / denominator)


def dense_flow(source, target):
    """DIS optical flow at reduced resolution, upsampled with scaled vectors."""
    ratio = min(1.0, DENSE_WIDTH / max(source.shape[1], source.shape[0]))
    size = (max(8, round(source.shape[1] * ratio)), max(8, round(source.shape[0] * ratio)))
    left = cv2.resize(source, size, interpolation=cv2.INTER_AREA)
    right = cv2.resize(target, size, interpolation=cv2.INTER_AREA)
    try:
        flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM).calc(left, right, None)
    except Exception:  # noqa: BLE001 - DIS can be absent in some builds
        flow = cv2.calcOpticalFlowFarneback(left, right, None, 0.5, 3, 15, 3, 5, 1.1, 0)
    flow = cv2.GaussianBlur(flow, (7, 7), 0)
    flow = cv2.resize(flow, (source.shape[1], source.shape[0]), interpolation=cv2.INTER_LINEAR)
    return (flow / ratio).astype(np.float32)


def sample_scalar(image, points):
    """Bilinearly sample a single-channel image at fractional positions."""
    height, width = image.shape[:2]
    points = np.asarray(points, dtype=np.float32).reshape(-1, 2)
    xs = np.clip(points[:, 0], 0, width - 1.001)
    ys = np.clip(points[:, 1], 0, height - 1.001)
    x0 = np.floor(xs).astype(np.int32)
    y0 = np.floor(ys).astype(np.int32)
    x1 = np.minimum(x0 + 1, width - 1)
    y1 = np.minimum(y0 + 1, height - 1)
    fx, fy = xs - x0, ys - y0
    top = image[y0, x0] * (1 - fx) + image[y0, x1] * fx
    bottom = image[y1, x0] * (1 - fx) + image[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def edge_similarity(image, ring, radius=8, min_edge=45.0):
    """Fit a similarity that moves an outline onto strong image edges.

    Each outline point searches along its normal for the strongest gradient.
    RANSAC then keeps the dominant transform, so background lines caught by a
    minority of points cannot drag the whole mask.
    """
    smooth = cv2.GaussianBlur(image, (3, 3), 0)
    gx = cv2.Sobel(smooth, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(smooth, cv2.CV_32F, 0, 1, ksize=3)
    edges = cv2.magnitude(gx, gy)
    count = len(ring)
    if count < 8:
        return None, 0.0
    tangent = np.roll(ring, -1, axis=0) - np.roll(ring, 1, axis=0)
    length = np.linalg.norm(tangent, axis=1, keepdims=True)
    tangent = tangent / np.maximum(length, 1e-6)
    normal = np.stack([-tangent[:, 1], tangent[:, 0]], axis=1)
    offsets = np.arange(-radius, radius + 1, dtype=np.float32)
    probes = ring[:, None, :] + normal[:, None, :] * offsets[None, :, None]
    values = sample_scalar(edges, probes.reshape(-1, 2)).reshape(count, len(offsets))
    best_index = np.argmax(values, axis=1)
    best = offsets[best_index]
    strength = values[np.arange(count), best_index]
    valid = strength > min_edge
    if int(valid.sum()) < 16:
        return None, float(valid.mean())
    targets = ring + normal * best[:, None]
    matrix, _ = cv2.estimateAffinePartial2D(ring[valid], targets[valid], method=cv2.RANSAC,
                                            ransacReprojThreshold=3.0, maxIters=3000, confidence=0.999)
    return matrix, float(valid.mean())


def field_from_matrix(frame: Frame, matrix):
    """Convert a work-resolution 2x3 affine into a full-resolution field."""
    work = np.eye(3, dtype=np.float64)
    work[:2] = np.asarray(matrix, dtype=np.float64)[:2]
    scale = frame.scale
    full = np.diag([1.0 / scale, 1.0 / scale, 1.0]) @ work @ np.diag([scale, scale, 1.0])
    height, width = frame.height, frame.width
    grid_x, grid_y = _grid(height, width)
    field = np.empty((height, width, 2), np.float32)
    # Write into the field directly: building temporaries and stacking them cost
    # more than the arithmetic itself at 1280x720.
    plane_x = field[..., 0]
    plane_y = field[..., 1]
    np.multiply(grid_x, full[0, 0], out=plane_x)
    plane_x += full[0, 1] * grid_y
    plane_x += full[0, 2]
    plane_x -= grid_x
    np.multiply(grid_x, full[1, 0], out=plane_y)
    plane_y += full[1, 1] * grid_y
    plane_y += full[1, 2]
    plane_y -= grid_y
    return field


def affine_matrix(source: Frame, target: Frame, mask):
    """Estimate a partial affine with LK+RANSAC, falling back to ECC."""
    options = dict(maxCorners=400, qualityLevel=0.01, minDistance=4, blockSize=5)
    points = cv2.goodFeaturesToTrack(source.small, mask=mask, **options)
    if points is None or len(points) < 8:
        spread = cv2.dilate(mask, np.ones((25, 25), np.uint8))
        points = cv2.goodFeaturesToTrack(source.small, mask=spread, **options)
    if points is None or len(points) < 8:
        points = cv2.goodFeaturesToTrack(source.small, **options)
    if points is not None and len(points) >= 8:
        settings = dict(winSize=(21, 21), maxLevel=3,
                        criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
        moved, status, _ = cv2.calcOpticalFlowPyrLK(source.small, target.small, points, None, **settings)
        if moved is not None:
            returned, reverse, _ = cv2.calcOpticalFlowPyrLK(target.small, source.small, moved, None, **settings)
            if returned is not None:
                good = (status.ravel() == 1) & (reverse.ravel() == 1)
                good &= np.linalg.norm(points[:, 0] - returned[:, 0], axis=1) < 1.5
                if good.sum() >= 8:
                    matrix, inliers = cv2.estimateAffinePartial2D(
                        points[good, 0], moved[good, 0], method=cv2.RANSAC, ransacReprojThreshold=2)
                    if matrix is not None and inliers is not None and inliers.sum() >= 8:
                        scale = math.hypot(matrix[0, 0], matrix[1, 0])
                        angle = abs(math.atan2(matrix[1, 0], matrix[0, 0]))
                        if 0.4 <= scale <= 2.5 and angle <= math.radians(45):
                            return matrix
    # Texture-poor area: align the whole frame with ECC instead.
    start = np.eye(2, 3, dtype=np.float32)
    try:
        _, warp_matrix = cv2.findTransformECC(
            source.small, target.small, start, cv2.MOTION_EUCLIDEAN,
            (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 80, 1e-5), None, 5)
    except cv2.error:
        return None
    scale = math.hypot(warp_matrix[0, 0], warp_matrix[1, 0])
    determinant = warp_matrix[0, 0] * warp_matrix[1, 1] - warp_matrix[0, 1] * warp_matrix[1, 0]
    if not 0.4 <= scale <= 2.5 or abs(determinant) < 1e-6:
        return None
    return warp_matrix


def identity_correlation(source: Frame, target: Frame, mask_small):
    """Baseline score of the untouched source region against the target."""
    region = cv2.dilate(mask_small, np.ones((25, 25), np.uint8)) > 0
    return region_correlation(source.small, source.edges, target, region)


def _region_std(image, region):
    values = image[region]
    return float(values.std()) if values.size else 0.0


def region_correlation(warped, warped_edges, target: Frame, region):
    """Correlation over the region, falling back to line art on flat skin.

    Flat anime skin has no photometric texture: a mask parked on the background
    correlates as well as a mask sitting on the object, so every candidate ties
    and the prior decides. Edges carry the outline and break that tie.
    """
    if int(region.sum()) < 64:
        return -1.0
    flat = min(_region_std(warped, region), _region_std(target.small, region)) < FLAT_STD
    edges = normalized_correlation(warped_edges, target.edges, region)
    if flat:
        return max(0.0, edges)
    colour = normalized_correlation(warped, target.small, region)
    if colour <= -1.0:
        return -1.0
    return 0.7 * colour + 0.3 * max(0.0, edges)


def evaluate(source: Frame, target: Frame, field_work, mask_small, baseline, prior):
    """Score a candidate field by masked correlation after warping."""
    warped = warp(source.small, field_work, cv2.BORDER_REPLICATE)
    warped_edges = warp(source.edges, field_work, cv2.BORDER_REPLICATE)
    warped_mask = warp(mask_small, field_work, cv2.BORDER_CONSTANT, 0)
    region = warped_mask > 127
    area = int(region.sum())
    original = int((mask_small > 127).sum())
    if area < 64 or area < original * MASK_RATIO_MIN:
        return None
    region = cv2.dilate(region.astype(np.uint8), np.ones((25, 25), np.uint8)) > 0
    correlation = region_correlation(warped, warped_edges, target, region)
    if correlation <= -1.0:
        return None
    improvement = max(0.0, correlation - baseline)
    score = 0.6 * max(0.0, correlation) + 0.4 * improvement + prior
    return float(min(1.0, max(0.0, score))), float(correlation)


def local_radius_scale(field, centers, radii):
    """Estimate how much a brush dab grew or shrank at its own position."""
    zeros = np.zeros_like(radii)
    offsets = np.stack([
        centers + np.stack([radii, zeros], axis=1),
        centers - np.stack([radii, zeros], axis=1),
        centers + np.stack([zeros, radii], axis=1),
        centers - np.stack([zeros, radii], axis=1),
    ])
    moved = offsets + sample_flow(field, offsets.reshape(-1, 2)).reshape(offsets.shape)
    span = np.maximum(radii, 1e-3) * 2
    horizontal = np.linalg.norm(moved[0] - moved[1], axis=1) / span
    vertical = np.linalg.norm(moved[2] - moved[3], axis=1) / span
    return np.clip((horizontal + vertical) / 2, 0.6, 1.6)


def ring_similarity(source_layer, hint_layer, count=64):
    """Best partial affine between two outlines, invariant to point order.

    The hint outline may be shifted relative to the source, so every cyclic
    correspondence is scored with RANSAC and the lowest reprojection error wins.
    """
    source = source_layer.get("polygon") or []
    hint = hint_layer.get("polygon") or []
    if len(source) < 3 or len(hint) < 3:
        return None
    a = resample_ring(np.asarray(source, np.float32), count)
    b = resample_ring(np.asarray(hint, np.float32), count)
    best = None

    def attempt(shift):
        nonlocal best
        rolled = np.roll(b, shift, axis=0)
        matrix, _ = cv2.estimateAffinePartial2D(a, rolled, method=cv2.RANSAC, ransacReprojThreshold=3)
        if matrix is None:
            return None
        predicted = (matrix[:, :2] @ a.T).T + matrix[:, 2]
        error = float(np.mean(np.linalg.norm(predicted - rolled, axis=1)))
        if best is None or error < best[0]:
            best = (error, matrix)
        return error

    # Coarse sweep, then refine around the winner: the full 64-shift RANSAC sweep
    # was the second most expensive stage and the error curve is smooth.
    step = 4
    best_shift = 0
    best_error = math.inf
    for shift in range(0, count, step):
        error = attempt(shift)
        if error is not None and error < best_error:
            best_error, best_shift = error, shift
    for shift in range(best_shift - step + 1, best_shift + step):
        if shift % step:
            attempt(shift % count)
    return best[1] if best else None


def apply_field(layer, field):
    """Deform polygon and brush dabs with a dense displacement field."""
    updated = copy.deepcopy(layer)
    polygon = updated.get("polygon") or []
    if len(polygon) >= 3 and not updated.get("manualBlank"):
        ring = resample_ring(np.asarray(polygon, np.float32), POLYGON_SAMPLES)
        moved = ring + sample_flow(field, ring)
        kept = [moved[0]]
        for point in moved[1:]:
            if float(np.linalg.norm(point - kept[-1])) > 0.75:
                kept.append(point)
        updated["polygon"] = [[float(x), float(y)] for x, y in kept]
    edits = updated.get("brushEdits") or []
    if edits:
        centers = np.asarray([[edit["x"], edit["y"]] for edit in edits], np.float32)
        radii = np.asarray([max(1.0, float(edit.get("radius", 1))) for edit in edits], np.float32)
        moved = centers + sample_flow(field, centers)
        scale = local_radius_scale(field, centers, radii)
        updated["brushEdits"] = [
            {**edit, "x": float(point[0]), "y": float(point[1]), "radius": float(max(1.0, radius * factor))}
            for edit, point, radius, factor in zip(edits, moved, radii, scale)
        ]
    return updated


_WORKERS = int(os.environ.get("CENSOR_TRACK_WORKERS", "0")) or max(1, min(8, (os.cpu_count() or 4) - 1))
_POOL = ThreadPoolExecutor(max_workers=_WORKERS, thread_name_prefix="censor-track")
# With the candidate pool already saturating the cores, OpenCV's own worker pool
# only adds contention: one thread per task measured faster than the default.
if _WORKERS > 1:
    cv2.setNumThreads(int(os.environ.get("CENSOR_TRACK_CV_THREADS", "1")))


def _flow_job(job, following: "Frame"):
    """Dense residual for one candidate, optionally measured from an aligned frame."""
    frame, base = job
    source = frame.full if base is None else warp(frame.full, base)
    return dense_flow(source, following.full)


def _score_candidate(candidate, following: "Frame"):
    name, source, field_full, mask, source_baseline, prior = candidate
    field_work = cv2.resize(field_full, (source.small.shape[1], source.small.shape[0]),
                            interpolation=cv2.INTER_AREA) * source.scale
    return evaluate(source, following, field_work, mask, source_baseline, prior)


def appearance_matrix(previous: "Frame", following: "Frame", layer, center=None):
    """Locate the layer patch (plus a context ring) in the next frame.

    The flow field follows the dominant motion, which on a static camera is the
    background. Matching the patch itself gives an absolute position instead of
    a local velocity, so a flat object that moves on its own still gets found.

    ``center`` (working coordinates) moves the search window: matching the
    anchor against a later frame needs to look where the object should be now,
    not where it was in the anchor.
    """
    polygon = np.asarray(layer.get("polygon") or [], np.float32).reshape(-1, 2)
    if len(polygon) < 3:
        return None
    scale = previous.scale
    xs = polygon[:, 0] * scale
    ys = polygon[:, 1] * scale
    x0, y0, x1, y1 = float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max())
    side = max(x1 - x0, y1 - y0)
    if side < 8:
        return None
    margin = APPEARANCE_MARGIN * side
    height, width = previous.small.shape
    bx0 = max(0, int(round(x0 - margin)))
    by0 = max(0, int(round(y0 - margin)))
    bx1 = min(width, int(round(x1 + margin)))
    by1 = min(height, int(round(y1 + margin)))
    if bx1 - bx0 < 8 or by1 - by0 < 8:
        return None
    template = previous.edges[by0:by1, bx0:bx1]
    th, tw = template.shape[:2]
    search = int(round(APPEARANCE_SEARCH * max(tw, th)))
    if center is None:
        rx0, ry0 = bx0 - search, by0 - search
    else:
        # Keep the template anchored on the box, but slide the window so it is
        # centred on where the object is expected to be.
        shift_x = int(round(float(center[0]) - (bx0 + tw / 2)))
        shift_y = int(round(float(center[1]) - (by0 + th / 2)))
        shift_x = max(-search * 2, min(search * 2, shift_x))
        shift_y = max(-search * 2, min(search * 2, shift_y))
        rx0, ry0 = bx0 - search + shift_x, by0 - search + shift_y
    rx0 = max(0, min(width - 1, rx0))
    ry0 = max(0, min(height - 1, ry0))
    rx1 = max(8, min(width, rx0 + tw + 2 * search))
    ry1 = max(8, min(height, ry0 + th + 2 * search))
    # Match on gradient magnitude, not colour: the static background inside the
    # context ring otherwise outvotes the object and the patch never moves.
    region = following.edges[ry0:ry1, rx0:rx1]
    factor = min(1.0, APPEARANCE_SIDE / max(tw, th))
    if factor < 1.0:
        # Template and search window must be resized together, otherwise the
        # match is looking for a shrunken patch in a full-size window.
        template = cv2.resize(template, (max(8, round(tw * factor)), max(8, round(th * factor))),
                              interpolation=cv2.INTER_AREA)
        region = cv2.resize(region, (max(8, round((rx1 - rx0) * factor)),
                                     max(8, round((ry1 - ry0) * factor))),
                            interpolation=cv2.INTER_AREA)
        th, tw = template.shape[:2]
    if region.shape[0] <= th or region.shape[1] <= tw:
        return None

    best = None
    neutral = None
    for zoom in APPEARANCE_SCALES:
        if zoom == 1.0:
            probe = template
        else:
            probe = cv2.resize(template, (max(8, round(tw * zoom)), max(8, round(th * zoom))),
                               interpolation=cv2.INTER_AREA)
        if probe.shape[0] > region.shape[0] or probe.shape[1] > region.shape[1]:
            continue
        response = cv2.matchTemplate(region, probe, cv2.TM_CCOEFF_NORMED)
        _, value, _, location = cv2.minMaxLoc(response)
        if zoom == 1.0:
            neutral = (value, zoom, location)
        if best is None or value > best[0]:
            best = (value, zoom, location)
    # A zoomed probe always fits a little better; only believe it when it is
    # clearly ahead, otherwise scale drift accumulates frame after frame.
    if best is not None and neutral is not None and best[1] != 1.0:
        if best[0] < neutral[0] + APPEARANCE_ZOOM_MARGIN:
            best = neutral
    if best is None or best[0] < APPEARANCE_MIN_SCORE:
        return None

    value, zoom, (left, top) = best
    # Back to working coordinates: p' = zoom * p + r0 + loc / factor - zoom * b
    matrix = np.array([
        [zoom, 0.0, rx0 + left / factor - zoom * bx0],
        [0.0, zoom, ry0 + top / factor - zoom * by0],
    ], np.float64)
    return matrix, float(value)


def polygon_area(polygon) -> float:
    points = np.asarray(polygon, np.float64).reshape(-1, 2)
    if len(points) < 3:
        return 0.0
    x = points[:, 0]
    y = points[:, 1]
    return float(0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


def clamp_area(updated, seed_area, width, height):
    """Keep the censor area within a band of the mask the user drew.

    A dense flow always carries a little divergence, so the outline grows a
    fraction of a percent per frame and the object eventually pokes out of a
    mask that swallowed the frame. The band allows the subject to come closer
    to the camera but stops the compounding.
    """
    if not seed_area:
        return updated
    polygon = np.asarray(updated.get("polygon") or [], np.float32).reshape(-1, 2)
    if len(polygon) < 3:
        return updated
    area = polygon_area(polygon)
    if area <= 0:
        return updated
    ratio = area / seed_area
    if AREA_TOLERANCE_MIN <= ratio <= AREA_TOLERANCE_MAX:
        return updated
    target = min(max(ratio, AREA_TOLERANCE_MIN), AREA_TOLERANCE_MAX)
    factor = math.sqrt(target / ratio)
    centre = polygon.mean(axis=0)
    updated = dict(updated)
    updated["polygon"] = (centre + (polygon - centre) * factor).tolist()
    return updated


def rigid_field(field, mask_small, frame: "Frame", allow_scale: bool = True):
    """Best similarity fit of a dense field over the mask, in full resolution.

    Applying the raw field point by point stretches the outline: the leading
    edge travels with the object while the trailing edge stays on the static
    background, so the area grows every frame until the object escapes the mask.
    Fitting one similarity keeps the shape and still follows translation,
    rotation and scale.

    ``allow_scale`` stays off for dense flows: their fitted scale creeps a
    fraction of a percent per frame and compounds into a mask that swallows the
    frame. Template matches keep their scale, which is deliberate and bounded.
    """
    ys, xs = np.nonzero(mask_small > 127)
    if len(xs) < 32:
        return None
    step = max(1, len(xs) // 256)
    xs = xs[::step].astype(np.float32)
    ys = ys[::step].astype(np.float32)
    points = np.stack([xs, ys], axis=-1)
    flow = sample_flow(field, points)
    # The outline covers the object and some static background. Letting the
    # background vote drags the fit towards "no motion", so the points that
    # actually travel get the weight.
    magnitude = np.linalg.norm(flow, axis=1)
    if magnitude.size >= 64:
        keep = magnitude >= np.percentile(magnitude, RIGID_MOTION_PERCENTILE)
        if int(keep.sum()) >= 32:
            points = points[keep]
            flow = flow[keep]
    matrix, _ = cv2.estimateAffinePartial2D(points, points + flow, method=cv2.RANSAC,
                                            ransacReprojThreshold=2.0)
    if matrix is None:
        return None
    if not allow_scale:
        scale = math.sqrt(abs(matrix[0, 0] * matrix[1, 1] - matrix[0, 1] * matrix[1, 0]))
        if scale > 1e-6:
            rotation = matrix[:, :2] / scale
            centre = points.mean(axis=0)
            # Dropping the scale moves every point towards the origin, so the
            # translation has to absorb it or the mask jumps sideways.
            matrix[:, 2] += (scale - 1.0) * (rotation @ centre)
            matrix[:, :2] = rotation
    return field_from_matrix(frame, matrix)


def frame_change(previous: "Frame", following: "Frame") -> float:
    """How much of the frame survived: 0 means identical, 1 means nothing matches.

    A hard cut scores near 1 because no candidate can explain it; a normal frame
    of animation stays low even when the subject moves fast.
    """
    whole = np.ones(previous.small.shape, bool)
    correlation = normalized_correlation(previous.small, following.small, whole)
    return 1.0 - max(0.0, correlation)


def flow_coherence(field, frame: "Frame", mask_small) -> float:
    """How much the region moves as one, 1 = one vector, 0 = half against half."""
    ys, xs = np.nonzero(mask_small > 127)
    if len(xs) < 32:
        return 1.0
    step = max(1, len(xs) // 256)
    points = np.stack([xs[::step], ys[::step]], axis=-1).astype(np.float32)
    work = cv2.resize(field, (frame.small.shape[1], frame.small.shape[0]),
                      interpolation=cv2.INTER_AREA) * frame.scale
    flow = sample_flow(work, points)
    magnitude = float(np.linalg.norm(flow, axis=1).mean())
    if magnitude < 1e-3:
        return 1.0
    return float(np.linalg.norm(flow.mean(axis=0)) / magnitude)


def _rigid_variant(field, frame: "Frame", mask_small, allow_scale: bool = True):
    """Similarity version of a dense field, or the field itself if the fit fails."""
    work = cv2.resize(field, (frame.small.shape[1], frame.small.shape[0]),
                      interpolation=cv2.INTER_AREA) * frame.scale
    rigid = rigid_field(work, mask_small, frame, allow_scale=allow_scale)
    return field if rigid is None else rigid


def track(request):
    previous = Frame(request["previousPath"])
    following = Frame(request["followingPath"])
    if (previous.height, previous.width) != (following.height, following.width):
        raise ValueError("Tracking requires readable frames of equal size.")

    layer = request["layer"]
    mask_full = rasterize(layer, previous.width, previous.height)
    if not np.any(mask_full):
        raise ValueError("Paint a nonempty censorship area before propagating.")
    if request.get("method") == "fixed":
        return {"tracked": True, "layer": copy.deepcopy(layer), "hintLayer": copy.deepcopy(layer),
                "confidence": 1.0, "mode": "fixed"}

    mask_small = cv2.resize(mask_full, (previous.small.shape[1], previous.small.shape[0]),
                            interpolation=cv2.INTER_NEAREST)
    baseline = identity_correlation(previous, following, mask_small)

    # Phase 0: a replaced scene cannot be tracked, and pretending otherwise is
    # what leaves a mask parked on the wrong part of a different shot.
    change = frame_change(previous, following)
    if change >= FRAME_CHANGE_GATE:
        return {"tracked": False, "reason": "scene-change", "frameChange": round(change, 3)}

    # Phase 1 (cheap, sequential): the base fields. Every dense residual is
    # measured from one of these, so they must exist before the flows run.
    plans = []   # name, source, mask, baseline, prior, kind, base, flow_key
    flows = {}   # flow_key -> (frame, base or None)

    affine = affine_matrix(previous, following, mask_small)
    if affine is not None:
        base = field_from_matrix(previous, affine)
        plans.append(("affine", previous, mask_small, baseline, 0.05, "field", base, None))
        plans.append(("hybrid", previous, mask_small, baseline, 0.10, "compose", base, "hybrid"))
        flows["hybrid"] = (previous, base)
    plans.append(("dense", previous, mask_small, baseline, 0.0, "flow", None, "dense"))
    flows["dense"] = (previous, None)

    # Patch matching: an absolute position that does not depend on the flow
    # following the background.
    appearance = appearance_matrix(previous, following, layer)
    if appearance is not None:
        matrix, support = appearance
        appearance_field = field_from_matrix(previous, matrix)
        plans.append(("appearance", previous, mask_small, baseline,
                      0.06 + 0.10 * min(1.0, support), "field", appearance_field, None))
        # Dense residual measured from the matched position: the absolute fix
        # stops drift, the flow adds the local deformation.
        plans.append(("appearance-hybrid", previous, mask_small, baseline, 0.12,
                      "compose", appearance_field, "appearance-hybrid"))
        flows["appearance-hybrid"] = (previous, appearance_field)

    anchor_layer = request.get("anchorLayer")
    anchor_path = request.get("anchorPath")
    if anchor_path and anchor_layer:
        anchor = Frame(anchor_path)
        if (anchor.height, anchor.width) == (previous.height, previous.width):
            anchor_mask_full = rasterize(anchor_layer, anchor.width, anchor.height)
            if np.any(anchor_mask_full):
                anchor_mask_small = cv2.resize(
                    anchor_mask_full, (anchor.small.shape[1], anchor.small.shape[0]),
                    interpolation=cv2.INTER_NEAREST)
                anchor_baseline = identity_correlation(anchor, following, anchor_mask_small)
                anchor_affine = affine_matrix(anchor, following, anchor_mask_small)
                if anchor_affine is not None:
                    anchor_base = field_from_matrix(anchor, anchor_affine)
                    plans.append(("anchor-affine", anchor, anchor_mask_small, anchor_baseline, 0.03,
                                  "field", anchor_base, None))
                    plans.append(("anchor-hybrid", anchor, anchor_mask_small, anchor_baseline, 0.08,
                                  "compose", anchor_base, "anchor-hybrid"))
                    flows["anchor-hybrid"] = (anchor, anchor_base)

                # Absolute re-localisation: match the anchor patch in this frame
                # near where the chain says it should be. Because it starts from
                # the anchor every time, it cannot accumulate drift.
                chain = np.asarray(layer.get("polygon") or [], np.float32).reshape(-1, 2)
                if len(chain) >= 3:
                    anchored = appearance_matrix(anchor, following, anchor_layer,
                                                 center=chain.mean(axis=0) * anchor.scale)
                    if anchored is not None:
                        matrix, support = anchored
                        anchored_field = field_from_matrix(anchor, matrix)
                        plans.append(("anchor-appearance", anchor, anchor_mask_small, anchor_baseline,
                                      0.08 + 0.12 * min(1.0, support), "field", anchored_field, None))
                        plans.append(("anchor-appearance-hybrid", anchor, anchor_mask_small,
                                      anchor_baseline, 0.14, "compose", anchored_field,
                                      "anchor-appearance-hybrid"))
                        flows["anchor-appearance-hybrid"] = (anchor, anchored_field)

    # Phase 2: the dense residuals, in parallel. Each is an independent DIS pass
    # and OpenCV releases the GIL, so threads give real speedup here.
    if flows:
        keys = list(flows)
        args = [flows[key] for key in keys]
        for key, flow in zip(keys, _POOL.map(lambda job: _flow_job(job, following), args)):
            flows[key] = flow

    # Phase 3: assemble the candidates in their original order so ties still
    # resolve to the earlier candidate.
    candidates = []
    for name, source, mask, source_baseline, prior, kind, base, flow_key in plans:
        if kind == "field":
            field_full = base
        elif kind == "flow":
            field_full = flows[flow_key]
        else:
            field_full = compose_fields(base, flows[flow_key])
        candidates.append((name, source, field_full, mask, source_baseline, prior))

    # Identity is always a candidate: if nothing moved, keeping the layer is right.
    candidates.append(("identity", previous, np.zeros((previous.height, previous.width, 2), np.float32),
                       mask_small, baseline, IDENTITY_PRIOR))

    # Phase 4: score every candidate, in parallel, then pick the best in order.
    scored_candidates = _POOL.map(lambda candidate: _score_candidate(candidate, following), candidates)
    best = None
    for candidate, scored in zip(candidates, scored_candidates):
        if scored is None:
            continue
        name, source, field_full, source_mask = candidate[0], candidate[1], candidate[2], candidate[3]
        score, correlation = scored
        if best is None or score > best[0]:
            best = (score, correlation, name, source, field_full, source_mask)

    if best is None:
        return {"tracked": False, "reason": "photometric", "score": 0.0,
                "frameChange": round(change, 3)}

    score, correlation, name, source, field, source_mask = best
    prior_confidence = float(request.get("confidence", 1.0) or 1.0)
    confidence = 0.7 * max(0.0, min(1.0, prior_confidence)) + 0.3 * max(0.0, correlation)
    if correlation < NCC_GATE or confidence < CONFIDENCE_GATE:
        return {"tracked": False, "reason": "low-confidence", "score": round(score, 3),
                "correlation": round(correlation, 3), "mode": name,
                "frameChange": round(change, 3)}

    # Always deform the layer the winning candidate was measured from, so an
    # anchor win resets accumulated drift instead of compounding it. The applied
    # motion is the similarity fit of the field, never the raw per-point field.
    source_layer = anchor_layer if name.startswith("anchor-") else layer
    # Only the pure patch matches carry a clean similarity. Composed ones
    # (appearance-hybrid) are dense fields and must be rigidified like the rest.
    # When the whole region travels together (camera pan, body moving with the
    # object) the raw field is accurate and keeps the shape. When the object
    # moves against a static background the field is split, and only a single
    # similarity avoids stretching the outline.
    coherence = flow_coherence(field, source, source_mask)
    if name in ("appearance", "anchor-appearance") or (not FORCE_RIGID and coherence >= COHERENCE_LIMIT):
        updated = apply_field(source_layer, field)
    else:
        updated = apply_field(source_layer, _rigid_variant(field, source, source_mask))
    seed_area = float(layer.get("trackingSeedArea") or 0.0) or polygon_area(layer.get("polygon") or [])
    updated = clamp_area(updated, seed_area, previous.width, previous.height)
    updated["trackingSeedArea"] = seed_area

    # The hint chain stays independent from the reported layer: feeding an
    # anchor-corrected outline back as the hint makes the similarity collapse.
    chain_field = None
    for candidate_name, _, candidate_field, *_ in candidates:
        if candidate_name == "hybrid":
            chain_field = candidate_field
            break
    if chain_field is None:
        for candidate_name, _, candidate_field, *_ in candidates:
            if candidate_name in ("affine", "dense"):
                chain_field = candidate_field
                break
    if chain_field is not None:
        hint_layer = apply_field(layer, _rigid_variant(chain_field, previous, mask_small))
    else:
        hint_layer = copy.deepcopy(updated)

    return {
        "tracked": True,
        "layer": updated,
        "hintLayer": hint_layer,
        "confidence": round(float(confidence), 4),
        "score": round(score, 4),
        "correlation": round(correlation, 4),
        "mode": name,
        "frameChange": round(change, 3),
    }


if __name__ == "__main__":
    serve(track)