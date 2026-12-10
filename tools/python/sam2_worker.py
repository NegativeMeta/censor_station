"""SAM 2.1 video propagation worker.

Runs in its own CUDA environment (``.venv-sam2``): the flow tracker is a CPU
OpenCV job, SAM 2 wants torch, so the server spawns this module with the other
interpreter instead of loading both in one process.

The video predictor needs a sequence, not two frames, so a request carries a
directory of numbered JPEGs plus the mask of one frame. It answers with a
polygon per frame, ready to become censorship layers.
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

# SAM 2 draws a tqdm bar per chunk; on a 168-frame pass that is pure log noise.
os.environ.setdefault("TQDM_DISABLE", "1")

import cv2
import numpy as np
import torch

REPO = Path(os.environ.get("SAM2_REPO", r"C:\Users\johin\Code_Library\AI\sam2"))
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))

from .protocol import serve  # noqa: E402

CONFIG = os.environ.get("SAM2_CONFIG", "configs/sam2.1/sam2.1_hiera_t.yaml")
CHECKPOINT = os.environ.get("SAM2_CKPT", str(REPO / "checkpoints" / "sam2.1_hiera_tiny.pt"))
POLYGON_EPSILON = float(os.environ.get("SAM2_POLYGON_EPSILON", "0.0035"))

_predictor = None


def device() -> str:
    return "cuda" if torch.cuda.is_available() else "cpu"


def predictor():
    global _predictor
    if _predictor is None:
        from sam2.build_sam import build_sam2_video_predictor

        if torch.cuda.is_available():
            torch.backends.cuda.matmul.allow_tf32 = True
            torch.backends.cudnn.allow_tf32 = True
        _predictor = build_sam2_video_predictor(CONFIG, CHECKPOINT, device=device())
    return _predictor


def raster(polygon, width, height) -> np.ndarray:
    canvas = np.zeros((height, width), np.uint8)
    points = np.asarray(polygon, np.float32).reshape(-1, 2)
    if len(points) >= 3:
        cv2.fillPoly(canvas, [points.astype(np.int32).reshape(-1, 1, 2)], 255)
    return canvas > 127


def outline(mask: np.ndarray) -> list[list[float]]:
    contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not contours:
        return []
    contour = max(contours, key=cv2.contourArea)
    approx = cv2.approxPolyDP(contour, POLYGON_EPSILON * cv2.arcLength(contour, True), True)
    return [[float(x), float(y)] for x, y in approx.reshape(-1, 2)]


def seed_mask(payload: dict, width: int, height: int) -> np.ndarray:
    """Prefer the rendered mask: a painted layer has strokes, not an outline."""
    path = payload.get("seedMaskPath")
    if path:
        image = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
        if image is not None:
            if image.shape[1] != width or image.shape[0] != height:
                image = cv2.resize(image, (width, height), interpolation=cv2.INTER_NEAREST)
            return image > 127
    return raster(payload.get("seedPolygon") or [], width, height)


def propagate(payload: dict) -> dict:
    directory = payload.get("framesDir")
    if not directory or not Path(directory).is_dir():
        raise ValueError("No se recibió una carpeta de frames válida.")
    width = int(payload["width"])
    height = int(payload["height"])
    seed_frame = int(payload.get("seedFrame") or 0)
    mask = seed_mask(payload, width, height)
    if not mask.any():
        # An empty seed makes the predictor answer nothing at all, which the app
        # would report as "no layers" instead of the real problem.
        raise ValueError("La máscara semilla está vacía.")

    state = predictor().init_state(video_path=str(directory), offload_video_to_cpu=True,
                                   offload_state_to_cpu=True)
    predictor().add_new_mask(inference_state=state, frame_idx=seed_frame, obj_id=1, mask=mask)

    polygons: dict[str, list] = {}
    started = time.perf_counter()
    for frame_index, _, masks in predictor().propagate_in_video(state):
        polygons[str(frame_index)] = outline((masks[0, 0] > 0.0).cpu().numpy())
    elapsed = (time.perf_counter() - started) * 1000
    predictor().reset_state(state)
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    count = max(1, len(polygons))
    return {
        "polygons": polygons,
        "msPerFrame": round(elapsed / count, 1),
        "device": device(),
        "seedFrame": seed_frame,
    }


def status(payload: dict) -> dict:
    return {
        "ready": _predictor is not None,
        "device": device(),
        "checkpoint": CHECKPOINT,
        "checkpointPresent": Path(CHECKPOINT).exists(),
    }


def handle(payload: dict) -> dict:
    command = payload.get("cmd") or "propagate"
    if command == "status":
        return status(payload)
    return propagate(payload)


if __name__ == "__main__":
    serve(handle)
