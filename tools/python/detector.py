"""Anime NSFW model loading and prediction normalization."""

from __future__ import annotations

import contextlib
import math
import sys
import tempfile
from pathlib import Path
from typing import Any

from .config import detector_image_size, model_path

TILE_TARGET_SIDE = 900
TILE_OVERLAP = 0.25
MAX_TILES = 9
NMS_IOU = 0.55
REFINE_THRESHOLD = 0.3
MAX_REFINE_REGIONS = 4
QUADRANT_OVERLAP = 0.2
QUADRANT_MIN_SCORE = 0.15
# Below this score the segmentation only covers the visible sliver of a hidden
# part, so the whole box gets censored instead of just that sliver.
MASK_BOX_SCORE = 0.5


def normalize(value: object) -> str:
    return " ".join(str(value).strip().lower().replace("_", "-").split())


def load_model() -> Any:
    try:
        from ultralytics import YOLO
    except ImportError as error:
        raise RuntimeError("Falta ultralytics. Instala dependencias con: python -m pip install -r requirements.txt") from error
    path = model_path()
    if not path.exists():
        raise RuntimeError(f"No se encontro el modelo anime NSFW en {path}. Descarga nsfw-anime-xl-x1280.pt y colocala en models.")
    with contextlib.redirect_stdout(sys.stderr), contextlib.redirect_stderr(sys.stderr):
        return YOLO(str(path))


def names_for(result: Any) -> dict[int, str]:
    names = result.names or {}
    return names if isinstance(names, dict) else {index: name for index, name in enumerate(names)}


def plan_tiles(width: int, height: int, target: int = TILE_TARGET_SIDE, overlap: float = TILE_OVERLAP, max_tiles: int = MAX_TILES) -> list[dict[str, int]]:
    """Overlapping tiles so small, partly hidden regions reach the model upscaled."""
    columns = max(1, math.ceil(width / target))
    rows = max(1, math.ceil(height / target))
    while columns * rows > max_tiles:
        if columns >= rows and columns > 1:
            columns -= 1
        elif rows > 1:
            rows -= 1
        else:
            break
    tile_width = width / columns
    tile_height = height / rows
    overlap_x = tile_width * overlap
    overlap_y = tile_height * overlap
    tiles: list[dict[str, int]] = []
    for row in range(rows):
        for column in range(columns):
            x = max(0, math.floor(column * tile_width - (overlap_x / 2 if column else 0)))
            y = max(0, math.floor(row * tile_height - (overlap_y / 2 if row else 0)))
            right = min(width, math.ceil((column + 1) * tile_width + (overlap_x / 2 if column < columns - 1 else 0)))
            bottom = min(height, math.ceil((row + 1) * tile_height + (overlap_y / 2 if row < rows - 1 else 0)))
            tiles.append({"x": x, "y": y, "w": max(1, right - x), "h": max(1, bottom - y)})
    return tiles


def _intersection_area(first: list[float], second: list[float]) -> float:
    left = max(first[0], second[0])
    top = max(first[1], second[1])
    right = min(first[0] + first[2], second[0] + second[2])
    bottom = min(first[1] + first[3], second[1] + second[3])
    return max(0.0, right - left) * max(0.0, bottom - top)


def _is_sliver_of(small: list[float], large: list[float]) -> bool:
    """A contained box that is a thin slice of the parent is an artifact, not a new part."""
    width_ratio = small[2] / large[2] if large[2] else 0
    height_ratio = small[3] / large[3] if large[3] else 0
    return min(width_ratio, height_ratio) < 0.55 and max(width_ratio, height_ratio) > 0.8


def _non_max_suppress(detections: list[dict[str, object]], iou_threshold: float = NMS_IOU) -> list[dict[str, object]]:
    """Drop duplicates coming from overlapping tiles, keeping the best score."""
    kept: list[dict[str, object]] = []
    for detection in sorted(detections, key=lambda entry: float(entry["score"]), reverse=True):
        box = detection["box"]
        duplicate = False
        for other in kept:
            if other["class"] != detection["class"]:
                continue
            other_box = other["box"]
            intersection = _intersection_area(box, other_box)
            union = box[2] * box[3] + other_box[2] * other_box[3] - intersection
            smaller = min(box[2] * box[3], other_box[2] * other_box[3])
            larger = max(box[2] * box[3], other_box[2] * other_box[3])
            if union > 0 and intersection / union >= iou_threshold:
                duplicate = True
                break
            if smaller <= 0 or intersection / smaller < 0.8:
                continue
            # Containment only means "same object" when both boxes are comparable or the
            # small one is just a slice: a compact small box inside a big one may be a
            # different, partly hidden part.
            small_box, large_box = (box, other_box) if box[2] * box[3] <= other_box[2] * other_box[3] else (other_box, box)
            if smaller >= larger * 0.33 or _is_sliver_of(small_box, large_box):
                duplicate = True
                break
        if not duplicate:
            kept.append(detection)
    return kept


def _collect(predictions: list[Any], requested_classes: set[str], offset_x: int = 0, offset_y: int = 0) -> list[dict[str, object]]:
    detections: list[dict[str, object]] = []
    for result in predictions:
        if result.boxes is None or result.masks is None:
            continue
        names = names_for(result)
        boxes = result.boxes.xyxy.cpu().tolist()
        scores = result.boxes.conf.cpu().tolist()
        class_ids = result.boxes.cls.cpu().tolist()
        polygons = result.masks.xy
        for index, (box, score, class_id) in enumerate(zip(boxes, scores, class_ids)):
            class_name = str(names.get(int(class_id), f"clase-{int(class_id)}"))
            if (requested_classes and normalize(class_name) not in requested_classes) or index >= len(polygons):
                continue
            x1, y1, x2, y2 = box
            left = max(0, int(round(x1))) + offset_x
            top = max(0, int(round(y1))) + offset_y
            width = max(1, int(round(x2 - x1)))
            height = max(1, int(round(y2 - y1)))
            polygon = [[max(0, int(round(point[0]))) + offset_x, max(0, int(round(point[1]))) + offset_y] for point in polygons[index].tolist()]
            # A weak mask (e.g. a half-hidden part) must never leave the region uncensored:
            # below MASK_BOX_SCORE the segmentation only covers the visible sliver, so the
            # whole box is censored instead.
            fallback = len(polygon) < 3 or float(score) < MASK_BOX_SCORE
            if fallback:
                polygon = [[left, top], [left + width, top], [left + width, top + height], [left, top + height]]
            detections.append({
                "class": class_name,
                "score": float(score),
                "box": [left, top, width, height],
                "polygon": polygon,
                "maskFallback": fallback,
            })
    return detections


def _expand_box(box: list[float], margin: float) -> list[float]:
    grow_x = max(box[2] * margin, 32)
    grow_y = max(box[3] * margin, 32)
    return [box[0] - grow_x, box[1] - grow_y, box[2] + grow_x * 2, box[3] + grow_y * 2]


def _boxes_overlap(first: list[float], second: list[float]) -> bool:
    return (first[0] < second[0] + second[2] and second[0] < first[0] + first[2]
            and first[1] < second[1] + second[3] and second[1] < first[1] + first[3])


def plan_refine_regions(detections: list[dict[str, object]], width: int, height: int, max_regions: int = MAX_REFINE_REGIONS) -> list[dict[str, int]]:
    """Zoom regions around confident detections, so a nearby half-hidden part is seen bigger."""
    groups: list[list[float]] = []
    for detection in sorted(detections, key=lambda entry: float(entry["score"]), reverse=True):
        box = detection["box"]
        padded = _expand_box(box, 0.5)
        target = next((group for group in groups if _boxes_overlap(_expand_box(group, 0.5), padded)), None)
        if target is None:
            if len(groups) < max_regions:
                groups.append([float(value) for value in box])
            continue
        right = max(target[0] + target[2], box[0] + box[2])
        bottom = max(target[1] + target[3], box[1] + box[3])
        target[0] = min(target[0], box[0])
        target[1] = min(target[1], box[1])
        target[2] = right - target[0]
        target[3] = bottom - target[1]
    regions: list[dict[str, int]] = []
    for group in groups:
        x, y, w, h = _expand_box(group, 0.4)
        left = max(0, math.floor(x))
        top = max(0, math.floor(y))
        region = {"x": left, "y": top, "w": max(1, min(width, math.ceil(x + w)) - left), "h": max(1, min(height, math.ceil(y + h)) - top)}
        if region["w"] * region["h"] < width * height * 0.8:
            regions.append(region)
    return regions


def plan_quadrants(width: int, height: int, overlap: float = QUADRANT_OVERLAP) -> list[dict[str, int]]:
    """Quadrants with a small overlap, magnified: the last resort for a hidden part."""
    half_width = width / 2
    half_height = height / 2
    pad_x = half_width * overlap
    pad_y = half_height * overlap
    regions: list[dict[str, int]] = []
    for row in range(2):
        for column in range(2):
            x = max(0, math.floor(column * half_width - pad_x))
            y = max(0, math.floor(row * half_height - pad_y))
            right = min(width, math.ceil((column + 1) * half_width + pad_x))
            bottom = min(height, math.ceil((row + 1) * half_height + pad_y))
            regions.append({"x": x, "y": y, "w": max(1, right - x), "h": max(1, bottom - y)})
    return regions


def _mirror_detections(detections: list[dict[str, object]], region: dict[str, int]) -> list[dict[str, object]]:
    axis = region["x"] * 2 + region["w"]
    return [{
        **detection,
        "box": [axis - detection["box"][0] - detection["box"][2], detection["box"][1], detection["box"][2], detection["box"][3]],
        "polygon": [[axis - point[0], point[1]] for point in detection["polygon"]],
    } for detection in detections]


def predict(model: Any, request: dict[str, Any]) -> list[dict[str, object]]:
    image_path = request["imagePath"]
    threshold = max(0.01, min(0.99, float(request.get("threshold", 0.5))))
    requested_classes = {normalize(value) for value in request.get("classes", []) if normalize(value)}
    detailed = bool(request.get("detailed"))
    aggressive = bool(request.get("aggressive"))
    if not detailed:
        with contextlib.redirect_stdout(sys.stderr), contextlib.redirect_stderr(sys.stderr):
            predictions = model.predict(source=image_path, conf=threshold, iou=0.45, imgsz=detector_image_size(), retina_masks=True, verbose=False)
        return _collect(predictions, requested_classes)

    from PIL import Image

    detections: list[dict[str, object]] = []
    with Image.open(image_path) as image:
        width, height = image.size
        for tile in plan_tiles(width, height):
            crop = image.crop((tile["x"], tile["y"], tile["x"] + tile["w"], tile["y"] + tile["h"]))
            handle = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
            handle.close()
            try:
                crop.save(handle.name)
                with contextlib.redirect_stdout(sys.stderr), contextlib.redirect_stderr(sys.stderr):
                    predictions = model.predict(source=handle.name, conf=threshold, iou=0.45, imgsz=detector_image_size(), retina_masks=True, verbose=False)
                detections.extend(_collect(predictions, requested_classes, tile["x"], tile["y"]))
            finally:
                Path(handle.name).unlink(missing_ok=True)
        # Zoom around confident detections so a nearby half-hidden part is seen bigger.
        # Each zoom runs normal and mirrored: some poses only read as a genital flipped.
        for region in plan_refine_regions(_non_max_suppress(detections), width, height):
            crop = image.crop((region["x"], region["y"], region["x"] + region["w"], region["y"] + region["h"]))
            for mirror in (False, True):
                handle = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
                handle.close()
                try:
                    (crop.transpose(Image.FLIP_LEFT_RIGHT) if mirror else crop).save(handle.name)
                    with contextlib.redirect_stdout(sys.stderr), contextlib.redirect_stderr(sys.stderr):
                        predictions = model.predict(source=handle.name, conf=REFINE_THRESHOLD, iou=0.45, imgsz=detector_image_size(), retina_masks=True, verbose=False)
                    found = _collect(predictions, requested_classes, region["x"], region["y"])
                    detections.extend(_mirror_detections(found, region) if mirror else found)
                finally:
                    Path(handle.name).unlink(missing_ok=True)
        if aggressive:
            # Last resort: magnified quadrants, mirrored too. Recovers parts hidden by
            # hair or cloth that the tight zoom misses, at the cost of more noise.
            quadrant_threshold = max(threshold, QUADRANT_MIN_SCORE)
            for region in plan_quadrants(width, height):
                crop = image.crop((region["x"], region["y"], region["x"] + region["w"], region["y"] + region["h"]))
                for mirror in (False, True):
                    handle = tempfile.NamedTemporaryFile(suffix=".png", delete=False)
                    handle.close()
                    try:
                        (crop.transpose(Image.FLIP_LEFT_RIGHT) if mirror else crop).save(handle.name)
                        with contextlib.redirect_stdout(sys.stderr), contextlib.redirect_stderr(sys.stderr):
                            predictions = model.predict(source=handle.name, conf=quadrant_threshold, iou=0.45, imgsz=detector_image_size(), retina_masks=True, verbose=False)
                        found = _collect(predictions, requested_classes, region["x"], region["y"])
                        detections.extend(_mirror_detections(found, region) if mirror else found)
                    finally:
                        Path(handle.name).unlink(missing_ok=True)
    return _non_max_suppress(detections)
