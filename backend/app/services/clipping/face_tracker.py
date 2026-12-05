"""ClipForge AI - Smart Subject, Active Speaker & Shot-Aware Video Framing Tracker."""
from __future__ import annotations

import math
import statistics
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

_MODEL_PATH = Path(__file__).resolve().parent / "models" / "face_detection_yunet_2023mar.onnx"

_HOG_DETECTOR: Optional[cv2.HOGDescriptor] = None


def _get_hog_detector() -> cv2.HOGDescriptor:
    global _HOG_DETECTOR
    if _HOG_DETECTOR is None:
        hog = cv2.HOGDescriptor()
        hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
        _HOG_DETECTOR = hog
    return _HOG_DETECTOR


def _clamp(val: float, lo: float, hi: float) -> float:
    return lo if val < lo else (hi if val > hi else val)


def _probe_video_meta(video_path: str) -> Tuple[int, int]:
    """Fast frame dimension lookup via ffprobe with OpenCV fallback."""
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height",
                "-of",
                "csv=p=0:s=x",
                video_path,
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if res.returncode == 0 and "x" in res.stdout:
            parts = res.stdout.strip().splitlines()[0].split("x")
            w, h = int(parts[0]), int(parts[1])
            if w > 0 and h > 0:
                return w, h
    except Exception:
        pass
    try:
        cap = cv2.VideoCapture(video_path)
        w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280)
        h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720)
        cap.release()
        if w > 0 and h > 0:
            return w, h
    except Exception:
        pass
    return 1280, 720


def _extract_frames_pipe(
    video_path: str,
    start_time: float,
    duration: float,
    target_w: int = 384,
    max_samples: int = 80,
    src_w: Optional[int] = None,
    src_h: Optional[int] = None,
) -> Tuple[List[np.ndarray], float, int, int]:
    """Decode downscaled RGB/BGR frames in a single FFmpeg pipe pass with no disk temp I/O."""
    if not src_w or not src_h:
        src_w, src_h = _probe_video_meta(video_path)
    aw = max(160, int(round(target_w / 2) * 2))
    ah = max(90, int(round((aw * src_h / max(1, src_w)) / 2) * 2))

    dur = max(0.5, float(duration))
    fps = min(3.5, max(2.0, max_samples / dur))
    cmd = [
        "ffmpeg",
        "-threads",
        "2",
        "-ss",
        f"{max(0.0, float(start_time)):.3f}",
        "-i",
        video_path,
        "-t",
        f"{dur:.3f}",
        "-vf",
        f"fps={fps:.4f},scale={aw}:{ah}:flags=fast_bilinear",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-v",
        "error",
        "-",
    ]
    res = subprocess.run(cmd, capture_output=True, timeout=60)
    frame_bytes = aw * ah * 3
    if not res.stdout or len(res.stdout) < frame_bytes:
        return [], fps, src_w, src_h

    n_frames = len(res.stdout) // frame_bytes
    frames: List[np.ndarray] = []
    buf = memoryview(res.stdout)
    for i in range(n_frames):
        arr = np.frombuffer(
            buf[i * frame_bytes : (i + 1) * frame_bytes], dtype=np.uint8
        ).reshape((ah, aw, 3))
        frames.append(arr)
    return frames, fps, src_w, src_h


def _detect_static_content_bounds(frames: List[np.ndarray]) -> Dict[str, float]:
    """
    Detect persistent black letterbox/pillarbox bars across the clip so crops stay
    inside real picture content without introducing false crops on dark scenes.
    """
    default_bounds = {"left": 0.0, "right": 1.0, "top": 0.0, "bottom": 1.0}
    if len(frames) < 2:
        return default_bounds

    step = max(1, len(frames) // 10)
    sampled = frames[::step][:10]
    ah, aw = sampled[0].shape[:2]
    gray_stack = np.stack([cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in sampled], axis=0)

    # Cols/rows must be consistently black & flat across ALL sampled frames
    col_p95 = np.percentile(gray_stack, 95, axis=(0, 1))
    col_std = np.std(gray_stack, axis=(0, 1))
    row_p95 = np.percentile(gray_stack, 95, axis=(0, 2))
    row_std = np.std(gray_stack, axis=(0, 2))

    is_black_col = (col_p95 < 18.0) & (col_std < 5.5)
    is_black_row = (row_p95 < 18.0) & (row_std < 5.5)

    left_px = 0
    while left_px < int(aw * 0.36) and is_black_col[left_px]:
        left_px += 1
    right_px = aw
    while right_px > int(aw * 0.64) and is_black_col[right_px - 1]:
        right_px -= 1

    top_px = 0
    while top_px < int(ah * 0.32) and is_black_row[top_px]:
        top_px += 1
    bottom_px = ah
    while bottom_px > int(ah * 0.68) and is_black_row[bottom_px - 1]:
        bottom_px -= 1

    c_left = left_px / float(aw)
    c_right = right_px / float(aw)
    c_top = top_px / float(ah)
    c_bottom = bottom_px / float(ah)

    if c_left < 0.025:
        c_left = 0.0
    if c_right > 0.975:
        c_right = 1.0
    if c_top < 0.025:
        c_top = 0.0
    if c_bottom > 0.975:
        c_bottom = 1.0

    if (c_right - c_left) < 0.24 or (c_bottom - c_top) < 0.28:
        return default_bounds

    return {
        "left": round(c_left, 4),
        "right": round(c_right, 4),
        "top": round(c_top, 4),
        "bottom": round(c_bottom, 4),
    }


def _grid_hsv_corr(hsv_a: np.ndarray, hsv_b: np.ndarray) -> float:
    """Compare spatial 3x2 HSV histograms to catch angle switches inside the same room."""
    h, w = hsv_a.shape[:2]
    corrs = []
    for gy in range(2):
        y0, y1 = gy * h // 2, (gy + 1) * h // 2
        for gx in range(3):
            x0, x1 = gx * w // 3, (gx + 1) * w // 3
            ha = cv2.calcHist([hsv_a[y0:y1, x0:x1]], [0, 1], None, [12, 12], [0, 180, 0, 256])
            hb = cv2.calcHist([hsv_b[y0:y1, x0:x1]], [0, 1], None, [12, 12], [0, 180, 0, 256])
            cv2.normalize(ha, ha)
            cv2.normalize(hb, hb)
            corrs.append(float(cv2.compareHist(ha, hb, cv2.HISTCMP_CORREL)))
    return float(sum(corrs) / max(1, len(corrs)))


def _detect_scene_cuts(frames: List[np.ndarray]) -> List[int]:
    """Return sorted start frame indices for continuous shots (always starts with 0)."""
    n = len(frames)
    if n <= 2:
        return [0]

    cuts = [0]
    prev_hsv = None
    prev_small = None

    for i, frame in enumerate(frames):
        small_color = cv2.resize(frame, (150, 84))
        hsv = cv2.cvtColor(small_color, cv2.COLOR_BGR2HSV)
        gray_small = cv2.cvtColor(cv2.resize(frame, (80, 45)), cv2.COLOR_BGR2GRAY).astype(np.float32)

        if prev_hsv is not None and prev_small is not None:
            ha = cv2.calcHist([prev_hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
            hb = cv2.calcHist([hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
            cv2.normalize(ha, ha)
            cv2.normalize(hb, hb)
            corr = float(cv2.compareHist(ha, hb, cv2.HISTCMP_CORREL))
            grid_corr = _grid_hsv_corr(prev_hsv, hsv)
            mad = float(np.mean(np.abs(gray_small - prev_small)))

            is_cut = (
                (corr < 0.76 and mad > 22.0)
                or (corr < 0.62 and mad > 10.0)
                or (grid_corr < 0.66 and mad > 24.0)
                or (grid_corr < 0.52 and mad > 10.0)
                or (mad > 52.0 and grid_corr < 0.85)
            )
            if is_cut and (i - cuts[-1]) >= 2:
                cuts.append(i)

        prev_hsv = hsv
        prev_small = gray_small

    return cuts


class _FaceDetector:
    """Unified YuNet primary + multi-cascade Haar fallback face detector."""

    def __init__(self, width: int, height: int):
        self.w = width
        self.h = height
        self.yunet = None
        if _MODEL_PATH.exists():
            try:
                det = cv2.FaceDetectorYN.create(
                    str(_MODEL_PATH), "", (width, height), 0.56, 0.3, 5000
                )
                self.yunet = det
            except Exception:
                self.yunet = None

        self.haar_front = None
        self.haar_alt2 = None
        self.haar_prof = None
        if self.yunet is None:
            self.haar_front = cv2.CascadeClassifier(
                cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
            )
            self.haar_alt2 = cv2.CascadeClassifier(
                cv2.data.haarcascades + "haarcascade_frontalface_alt2.xml"
            )
            self.haar_prof = cv2.CascadeClassifier(
                cv2.data.haarcascades + "haarcascade_profileface.xml"
            )

    def detect(self, frame: np.ndarray, bounds: Dict[str, float]) -> List[Dict[str, Any]]:
        faces: List[Dict[str, Any]] = []
        inv_w = 1.0 / float(self.w)
        inv_h = 1.0 / float(self.h)

        if self.yunet is not None:
            _, raw = self.yunet.detect(frame)
            if raw is not None:
                for row in raw:
                    x, y, bw, bh = float(row[0]), float(row[1]), float(row[2]), float(row[3])
                    conf = float(row[14])
                    nx, ny, nw, nh = x * inv_w, y * inv_h, bw * inv_w, bh * inv_h
                    cx, cy = nx + 0.5 * nw, ny + 0.5 * nh
                    if not _inside_bounds(cx, cy, bounds) or nw < 0.014 or nh < 0.020:
                        continue
                    # YuNet mouth landmarks indices: right mouth (10,11), left mouth (12,13)
                    rm_x, rm_y = float(row[10]) * inv_w, float(row[11]) * inv_h
                    lm_x, lm_y = float(row[12]) * inv_w, float(row[13]) * inv_h
                    faces.append({
                        "x": nx,
                        "y": ny,
                        "w": nw,
                        "h": nh,
                        "cx": cx,
                        "cy": cy,
                        "conf": conf,
                        "mouth_x": 0.5 * (rm_x + lm_x),
                        "mouth_y": 0.5 * (rm_y + lm_y),
                    })
            return faces

        gray = cv2.equalizeHist(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY))
        boxes: List[Tuple[int, int, int, int, float]] = []
        for det, sc in ((self.haar_front, 0.72), (self.haar_alt2, 0.75)):
            if not det.empty():
                for x, y, bw, bh in det.detectMultiScale(gray, 1.12, 4, minSize=(22, 22)):
                    boxes.append((int(x), int(y), int(bw), int(bh), sc))
        if not self.haar_prof.empty():
            for x, y, bw, bh in self.haar_prof.detectMultiScale(gray, 1.12, 4, minSize=(22, 22)):
                boxes.append((int(x), int(y), int(bw), int(bh), 0.65))
            flipped = cv2.flip(gray, 1)
            for x, y, bw, bh in self.haar_prof.detectMultiScale(flipped, 1.12, 4, minSize=(22, 22)):
                boxes.append((self.w - int(x) - int(bw), int(y), int(bw), int(bh), 0.65))

        for x, y, bw, bh, sc in _nms_boxes(boxes):
            nx, ny, nw, nh = x * inv_w, y * inv_h, bw * inv_w, bh * inv_h
            cx, cy = nx + 0.5 * nw, ny + 0.5 * nh
            if not _inside_bounds(cx, cy, bounds) or nw < 0.022 or nh < 0.030:
                continue
            faces.append({
                "x": nx,
                "y": ny,
                "w": nw,
                "h": nh,
                "cx": cx,
                "cy": cy,
                "conf": sc,
                "mouth_x": cx,
                "mouth_y": ny + 0.78 * nh,
            })
        return faces


def _inside_bounds(cx: float, cy: float, bounds: Dict[str, float]) -> bool:
    return bounds["left"] <= cx <= bounds["right"] and bounds["top"] <= cy <= bounds["bottom"]


def _nms_boxes(boxes: List[Tuple[int, int, int, int, float]], iou_thr: float = 0.4) -> List[Tuple[int, int, int, int, float]]:
    if not boxes:
        return []
    ordered = sorted(boxes, key=lambda b: b[4] * b[2] * b[3], reverse=True)
    kept: List[Tuple[int, int, int, int, float]] = []
    for cand in ordered:
        x1, y1, w1, h1, _ = cand
        overlap = False
        for kx, ky, kw, kh, _ in kept:
            ix1, iy1 = max(x1, kx), max(y1, ky)
            ix2, iy2 = min(x1 + w1, kx + kw), min(y1 + h1, ky + kh)
            inter = max(0, ix2 - ix1) * max(0, iy2 - iy1)
            union = w1 * h1 + kw * kh - inter
            if union > 0 and inter / union > iou_thr:
                overlap = True
                break
        if not overlap:
            kept.append(cand)
    return kept


def _compensated_motion_map(
    prev_gray: np.ndarray, curr_gray: np.ndarray, bounds: Dict[str, float]
) -> np.ndarray:
    """Compute foreground motion heatmap with global camera-pan compensation."""
    h, w = curr_gray.shape[:2]
    sw, sh = 160, max(90, int(round(160 * h / max(1, w))))
    g0 = cv2.resize(prev_gray, (sw, sh)).astype(np.float32)
    g1 = cv2.resize(curr_gray, (sw, sh)).astype(np.float32)

    try:
        (dx, dy), _ = cv2.phaseCorrelate(g0, g1)
        if abs(dx) < sw * 0.15 and abs(dy) < sh * 0.15:
            m = np.float32([[1.0, 0.0, dx], [0.0, 1.0, dy]])
            g0_aligned = cv2.warpAffine(g0, m, (sw, sh), borderMode=cv2.BORDER_REPLICATE)
        else:
            g0_aligned = g0
    except Exception:
        g0_aligned = g0

    diff = np.abs(g1 - g0_aligned)
    diff[diff < 10.0] = 0.0
    # Suppress outside active content bounds
    x0 = int(round(bounds["left"] * sw))
    x1 = int(round(bounds["right"] * sw))
    y0 = int(round(bounds["top"] * sh))
    y1 = int(round(bounds["bottom"] * sh))
    mask = np.zeros_like(diff)
    mask[y0:y1, x0:x1] = 1.0
    return diff * mask


def _detect_action_or_person_focus(
    frame: np.ndarray,
    curr_gray: np.ndarray,
    prev_gray: Optional[np.ndarray],
    bounds: Dict[str, float],
    run_hog: bool = True,
) -> Optional[Tuple[float, float, float]]:
    """
    Fallback subject localization when faces are unseen (person turned around, action shot).
    Combines HOG upright-person detection + camera-compensated motion energy + edge saliency.
    Returns (cx, cy, confidence) or None.
    """
    h, w = curr_gray.shape[:2]
    if run_hog:
        try:
            hog = _get_hog_detector()
            scale = 400.0 / float(w)
            small = cv2.resize(frame, (400, max(120, int(round(h * scale)))))
            rects, weights = hog.detectMultiScale(
                small, winStride=(16, 16), padding=(8, 8), scale=1.10
            )
            best_score = 0.0
            best_pt: Optional[Tuple[float, float, float]] = None
            sh, sw = small.shape[:2]
            for (rx, ry, rw, rh), wt in zip(rects, weights):
                score = float(wt)
                if score < 0.45:
                    continue
                cx = (rx + 0.5 * rw) / float(sw)
                # Focus upper torso/head region rather than knees
                cy = (ry + 0.30 * rh) / float(sh)
                if _inside_bounds(cx, cy, bounds) and score > best_score:
                    best_score = score
                    best_pt = (cx, cy, min(0.9, 0.5 + score * 0.3))
            if best_pt is not None:
                return best_pt
        except Exception:
            pass

    if prev_gray is not None:
        motion = _compensated_motion_map(prev_gray, curr_gray, bounds)
        mh, mw = motion.shape
        total_m = float(np.sum(motion))
        if total_m > mw * mh * 0.45:
            # Find peak motion window of ~25% frame width
            col_profile = np.sum(motion, axis=0)
            win = max(5, int(round(mw * 0.22)))
            kernel = np.ones(win, dtype=np.float32)
            conv = np.convolve(col_profile, kernel, mode="same")
            bx = int(np.argmax(conv))
            cx = (bx + 0.5) / float(mw)
            # Local vertical centroid around bx
            x_a, x_b = max(0, bx - win // 2), min(mw, bx + win // 2 + 1)
            row_profile = np.sum(motion[:, x_a:x_b], axis=1)
            r_sum = float(np.sum(row_profile))
            cy = (
                float(np.sum(row_profile * np.arange(mh)) / r_sum) / float(mh)
                if r_sum > 1e-3
                else 0.42
            )
            return (_clamp(cx, bounds["left"], bounds["right"]), _clamp(cy, bounds["top"], bounds["bottom"]), 0.55)

    # Static saliency fallback (spectral/edge contrast inside content bounds)
    x0 = int(round(bounds["left"] * w))
    x1 = int(round(bounds["right"] * w))
    y0 = int(round(bounds["top"] * h))
    y1 = int(round(bounds["bottom"] * h))
    roi = curr_gray[y0:y1, x0:x1]
    if roi.size == 0:
        return None
    edges = np.abs(cv2.Laplacian(roi, cv2.CV_32F, ksize=3))
    rw = roi.shape[1]
    xs = np.linspace(0.0, 1.0, rw, dtype=np.float32)
    # Mild central Gaussian prior so background corners do not pull focus
    prior = np.exp(-((xs - 0.5) ** 2) / (2 * 0.30 ** 2))
    col_sal = np.mean(edges, axis=0) * prior
    win = max(8, int(round(rw * 0.25)))
    conv = np.convolve(col_sal, np.ones(win, dtype=np.float32), mode="same")
    bx = int(np.argmax(conv))
    cx = bounds["left"] + ((bx + 0.5) / float(rw)) * (bounds["right"] - bounds["left"])
    return (_clamp(cx, bounds["left"], bounds["right"]), 0.42, 0.30)


def _patch_mouth_activity(
    prev_gray: Optional[np.ndarray],
    curr_gray: np.ndarray,
    prev_face: Optional[Dict[str, Any]],
    curr_face: Dict[str, Any],
) -> Tuple[float, float]:
    """
    Estimate lip articulation energy and head/torso gesture energy for a matched face.
    Returns (mouth_energy, gesture_energy).
    """
    if prev_gray is None or prev_face is None:
        return 0.0, 0.0

    h, w = curr_gray.shape[:2]
    pw = max(14, int(round(curr_face["w"] * w * 0.45)))
    ph = max(10, int(round(curr_face["h"] * h * 0.28)))

    def _crop_norm(gray: np.ndarray, mx_n: float, my_n: float) -> Optional[np.ndarray]:
        cx = int(round(mx_n * w))
        cy = int(round(my_n * h))
        x0, x1 = max(0, cx - pw // 2), min(w, cx + pw // 2)
        y0, y1 = max(0, cy - ph // 2), min(h, cy + ph // 2)
        if x1 - x0 < 6 or y1 - y0 < 5:
            return None
        patch = cv2.resize(gray[y0:y1, x0:x1], (20, 14)).astype(np.float32)
        patch -= np.mean(patch)
        return patch

    p0 = _crop_norm(prev_gray, prev_face["mouth_x"], prev_face["mouth_y"])
    p1 = _crop_norm(curr_gray, curr_face["mouth_x"], curr_face["mouth_y"])
    mouth_e = float(np.mean(np.abs(p1 - p0)) / 255.0) if (p0 is not None and p1 is not None) else 0.0

    # Upper-body/head motion normalized by bbox scale
    dx = abs(curr_face["cx"] - prev_face["cx"]) / max(0.02, curr_face["w"])
    dy = abs(curr_face["cy"] - prev_face["cy"]) / max(0.02, curr_face["h"])
    gesture_e = min(1.0, 0.5 * (dx + dy))
    return mouth_e, gesture_e


def _filter_foreground_faces(
    faces: List[Dict[str, Any]],
    shot_max_area: float,
    motion_map: Optional[np.ndarray] = None,
) -> List[Dict[str, Any]]:
    """
    Drop tiny background crowd faces and downweight static corner picture-in-picture
    webcams when main-viewport faces or strong main-canvas action exist.
    """
    if not faces:
        return []

    kept: List[Dict[str, Any]] = []
    for f in faces:
        area = f["w"] * f["h"]
        # Drop tiny distant passersby (< 26% of main face area and < 2.3% width)
        if shot_max_area > 0.0025 and area < shot_max_area * 0.24 and f["w"] < 0.024:
            continue
        if f["conf"] < 0.62 and f["w"] < 0.024:
            continue
        kept.append(f)

    if not kept:
        # Check if ALL detections were tiny crowd bystanders while main action happens elsewhere
        if max(f["w"] for f in faces) < 0.026 and motion_map is not None:
            return []
        return sorted(faces, key=lambda b: b["conf"] * b["w"] * b["h"], reverse=True)[:1]

    # Check if there is both a small corner face (e.g. corner PIP webcam) and another main face
    if len(kept) >= 2:
        non_corner = [
            f for f in kept
            if not (f["w"] < 0.060 and f["cy"] < 0.34 and (f["cx"] < 0.20 or f["cx"] > 0.80))
        ]
        if non_corner:
            return non_corner

    return kept


def _face_portrait_cy(
    face: Dict[str, Any],
    crop_h_norm: float,
    bounds: Dict[str, float],
) -> float:
    """
    Compute headroom-safe vertical crop center (upper-third framing rule).
    Ensures hair/forehead above face bbox is not clipped and chin stays above subtitles.
    """
    ch_avail = bounds["bottom"] - bounds["top"]
    half_h = min(0.5 * ch_avail, 0.5 * crop_h_norm)
    lo = bounds["top"] + half_h
    hi = bounds["bottom"] - half_h
    if hi <= lo + 1e-4:
        return 0.5 * (bounds["top"] + bounds["bottom"])

    head_top = max(bounds["top"], face["y"] - 0.38 * face["h"])
    face_bottom = min(bounds["bottom"], face["y"] + face["h"] * 1.15)
    face_cy = face["y"] + 0.42 * face["h"]

    # Place face slightly above vertical center (~38% down in crop)
    target_cy = face_cy + 0.12 * crop_h_norm
    # Clamp so top of head keeps >= 5% margin from top crop edge
    max_cy_for_head = head_top + 0.45 * crop_h_norm
    min_cy_for_chin = face_bottom - 0.38 * crop_h_norm
    if min_cy_for_chin <= max_cy_for_head:
        target_cy = _clamp(target_cy, min_cy_for_chin, max_cy_for_head)
    else:
        target_cy = max_cy_for_head
    return _clamp(target_cy, lo, hi)


def _optical_flow_bridge(
    prev_gray: np.ndarray, curr_gray: np.ndarray, last_cx: float, last_cy: float
) -> Optional[Tuple[float, float]]:
    """Track slight subject drift across brief 1-4 frame face occlusion using Lucas-Kanade flow."""
    h, w = curr_gray.shape[:2]
    px, py = int(round(last_cx * w)), int(round(last_cy * h))
    rx, ry = max(24, int(w * 0.08)), max(24, int(h * 0.14))
    mask = np.zeros_like(prev_gray)
    mask[max(0, py - ry) : min(h, py + ry), max(0, px - rx) : min(w, px + rx)] = 255
    pts = cv2.goodFeaturesToTrack(prev_gray, maxCorners=18, qualityLevel=0.05, minDistance=6, mask=mask)
    if pts is None or len(pts) < 3:
        return None
    nxt, st, _ = cv2.calcOpticalFlowPyrLK(prev_gray, curr_gray, pts, None, winSize=(15, 15))
    if nxt is None or st is None:
        return None
    good_prev = pts[st.flatten() == 1]
    good_nxt = nxt[st.flatten() == 1]
    if len(good_prev) < 2:
        return None
    dx = float(np.median(good_nxt[:, 0, 0] - good_prev[:, 0, 0])) / float(w)
    dy = float(np.median(good_nxt[:, 0, 1] - good_prev[:, 0, 1])) / float(h)
    if abs(dx) > 0.15 or abs(dy) > 0.15:
        return None
    return _clamp(last_cx + dx, 0.0, 1.0), _clamp(last_cy + dy, 0.0, 1.0)


def _plan_shot_targets(
    frames: List[np.ndarray],
    grays: List[np.ndarray],
    shot_start: int,
    shot_end: int,
    fps: float,
    detector: _FaceDetector,
    bounds: Dict[str, float],
    crop_w_norm: float,
    crop_h_norm: float,
) -> Tuple[List[Dict[str, float]], int, bool]:
    """
    Analyze frames inside one continuous shot [shot_start, shot_end).
    Returns (raw_points, face_hits, multi_speaker_used).
    """
    n_shot = shot_end - shot_start
    raw_faces_list: List[List[Dict[str, Any]]] = []
    shot_max_area = 0.0

    for idx in range(shot_start, shot_end):
        f_list = detector.detect(frames[idx], bounds)
        raw_faces_list.append(f_list)
        for f in f_list:
            shot_max_area = max(shot_max_area, f["w"] * f["h"])

    # Assign continuous local track IDs & smooth speaker activity within the shot
    tracks: Dict[int, Dict[str, Any]] = {}
    next_tid = 1
    prev_assigned: List[Tuple[int, Dict[str, Any]]] = []

    active_tid: Optional[int] = None
    last_switch_idx = shot_start
    candidate_tid: Optional[int] = None
    candidate_streak = 0
    face_hits = 0
    multi_speaker = False
    last_good_face: Optional[Tuple[int, float, float, float]] = None

    results: List[Dict[str, float]] = []

    for local_i in range(n_shot):
        g_idx = shot_start + local_i
        t_rel = g_idx / fps
        prev_gray = grays[g_idx - 1] if local_i > 0 else None
        curr_gray = grays[g_idx]
        motion = _compensated_motion_map(prev_gray, curr_gray, bounds) if prev_gray is not None else None

        fg_faces = _filter_foreground_faces(raw_faces_list[local_i], shot_max_area, motion)

        # Match detected foreground faces to short-term shot tracks
        curr_assigned: List[Tuple[int, Dict[str, Any]]] = []
        used_tids = set()
        for f in sorted(fg_faces, key=lambda b: b["w"] * b["h"] * b["conf"], reverse=True):
            best_tid = None
            best_dist = 0.14
            prev_match_face = None
            for tid, tr in tracks.items():
                if tid in used_tids or (local_i - tr["last_i"]) > max(3, int(round(fps * 0.9))):
                    continue
                dist = math.hypot(f["cx"] - tr["cx"], f["cy"] - tr["cy"])
                if dist < best_dist:
                    best_dist = dist
                    best_tid = tid
                    prev_match_face = tr["last_face"]

            if best_tid is None:
                best_tid = next_tid
                next_tid += 1
                tracks[best_tid] = {
                    "ema": 0.02 * f["conf"] * (0.5 + f["w"] * 5.0),
                    "cx": f["cx"],
                    "cy": f["cy"],
                    "last_i": local_i,
                    "last_face": f,
                }
                mouth_e, gest_e = 0.0, 0.0
            else:
                mouth_e, gest_e = _patch_mouth_activity(prev_gray, curr_gray, prev_match_face, f)
                raw_act = mouth_e * 1.4 + gest_e * 0.25 + min(0.08, f["w"] * 0.4) * f["conf"]
                tracks[best_tid]["ema"] = 0.65 * tracks[best_tid]["ema"] + 0.35 * raw_act
                tracks[best_tid]["cx"] = f["cx"]
                tracks[best_tid]["cy"] = f["cy"]
                tracks[best_tid]["last_i"] = local_i
                tracks[best_tid]["last_face"] = f

            used_tids.add(best_tid)
            curr_assigned.append((best_tid, f))

        if curr_assigned:
            face_hits += 1

        # Case 1: Two or more high-confidence, spatially distinct foreground faces
        strong_assigned = [item for item in curr_assigned if item[1]["conf"] >= 0.72]
        if len(strong_assigned) >= 2:
            ranked = sorted(
                strong_assigned,
                key=lambda item: tracks[item[0]]["ema"] + 0.04 * (item[1]["w"] / max(0.02, shot_max_area ** 0.5)),
                reverse=True,
            )
            tid_a, fa = ranked[0]
            tid_b, fb = ranked[1]
            # Ignore near-duplicate boxes on same person
            if abs(fa["cx"] - fb["cx"]) < max(fa["w"], fb["w"]) * 0.9:
                strong_assigned = [(tid_a, fa)]

        if len(strong_assigned) >= 2:
            multi_speaker = True
            ranked = sorted(
                strong_assigned,
                key=lambda item: tracks[item[0]]["ema"] + 0.04 * (item[1]["w"] / max(0.02, shot_max_area ** 0.5)),
                reverse=True,
            )
            tid_a, fa = ranked[0]
            tid_b, fb = ranked[1]

            pad_a = max(0.040, fa["w"] * 0.85)
            pad_b = max(0.040, fb["w"] * 0.85)
            union_left = min(fa["cx"] - pad_a, fb["cx"] - pad_b)
            union_right = max(fa["cx"] + pad_a, fb["cx"] + pad_b)
            union_span = union_right - union_left

            if union_span <= crop_w_norm * 0.92 and abs(fa["cy"] - fb["cy"]) < 0.35:
                # Both speakers fit cleanly together inside one vertical/square frame!
                target_cx = 0.5 * (union_left + union_right)
                cy_a = _face_portrait_cy(fa, min(crop_h_norm, 0.85), bounds)
                cy_b = _face_portrait_cy(fb, min(crop_h_norm, 0.85), bounds)
                target_cy = 0.5 * (cy_a + cy_b)
                active_tid = tid_a
                last_good_face = (local_i, target_cx, target_cy, max(fa["w"], fb["w"]))
                results.append({"t": t_rel, "cx": target_cx, "cy": target_cy, "conf": 0.95, "allow_zoom": 0.0})
                prev_assigned = curr_assigned
                continue

            # Speakers too far apart -> follow active speaker with anti-jitter hysteresis
            present_ids = {tid: f for tid, f in strong_assigned}
            if active_tid not in present_ids:
                # Only switch away immediately if current active speaker has left
                active_tid = tid_a
                last_switch_idx = g_idx
                candidate_tid = None
                candidate_streak = 0
            else:
                cur_score = tracks[active_tid]["ema"]
                top_tid, _ = ranked[0]
                top_score = tracks[top_tid]["ema"]
                dwell_sec = (g_idx - last_switch_idx) / fps
                if top_tid != active_tid and dwell_sec >= 2.0 and top_score > cur_score * 1.42 + 0.012:
                    if candidate_tid == top_tid:
                        candidate_streak += 1
                    else:
                        candidate_tid = top_tid
                        candidate_streak = 1
                    if candidate_streak >= max(2, int(round(fps * 0.6))):
                        active_tid = top_tid
                        last_switch_idx = g_idx
                        candidate_tid = None
                        candidate_streak = 0
                else:
                    candidate_tid = None
                    candidate_streak = 0

            chosen_face = present_ids[active_tid]
            target_cx = chosen_face["cx"]
            target_cy = _face_portrait_cy(chosen_face, min(crop_h_norm, 0.85), bounds)
            last_good_face = (local_i, target_cx, target_cy, chosen_face["w"])
            results.append({"t": t_rel, "cx": target_cx, "cy": target_cy, "conf": 0.92, "allow_zoom": 1.0})

        elif len(curr_assigned) >= 1:
            tid, chosen_face = sorted(
                curr_assigned,
                key=lambda item: item[1]["conf"] * item[1]["w"] * item[1]["h"],
                reverse=True,
            )[0]
            if active_tid is None or active_tid not in {t for t, _ in prev_assigned}:
                active_tid = tid
                last_switch_idx = g_idx
            else:
                active_tid = tid
            target_cx = chosen_face["cx"]
            target_cy = _face_portrait_cy(chosen_face, min(crop_h_norm, 0.85), bounds)
            last_good_face = (local_i, target_cx, target_cy, chosen_face["w"])
            results.append({"t": t_rel, "cx": target_cx, "cy": target_cy, "conf": chosen_face["conf"], "allow_zoom": 1.0})

        else:
            # 0 foreground faces detected on this frame:
            # Bridge short head-turn occlusion via Lucas-Kanade optical flow if face seen recently
            bridged = None
            if (
                last_good_face is not None
                and prev_gray is not None
                and (local_i - last_good_face[0]) <= max(3, int(round(fps * 1.1)))
            ):
                flow_pos = _optical_flow_bridge(prev_gray, curr_gray, last_good_face[1], last_good_face[2])
                if flow_pos is not None:
                    bridged = (flow_pos[0], flow_pos[1], 0.65)
                    last_good_face = (local_i, flow_pos[0], flow_pos[1], last_good_face[3])
                else:
                    bridged = (last_good_face[1], last_good_face[2], 0.55)

            if bridged is not None:
                results.append({"t": t_rel, "cx": bridged[0], "cy": bridged[1], "conf": bridged[2], "allow_zoom": 1.0})
            else:
                # Action / non-face shot: run HOG every 4th frame for speed, motion/saliency every frame
                action_pt = _detect_action_or_person_focus(
                    frames[g_idx], curr_gray, prev_gray, bounds, run_hog=(local_i % 4 == 0)
                )
                if action_pt is not None:
                    results.append({"t": t_rel, "cx": action_pt[0], "cy": action_pt[1], "conf": action_pt[2], "allow_zoom": 1.0})
                elif results:
                    results.append({**results[-1], "t": t_rel, "conf": 0.25})
                else:
                    mid_x = 0.5 * (bounds["left"] + bounds["right"])
                    mid_y = 0.42 * (bounds["bottom"] - bounds["top"]) + bounds["top"]
                    results.append({"t": t_rel, "cx": mid_x, "cy": mid_y, "conf": 0.2, "allow_zoom": 1.0})

        prev_assigned = curr_assigned

    return results, face_hits, multi_speaker


def _clamp_point(
    cx: float,
    cy: float,
    crop_w_norm: float,
    crop_h_norm: float,
    bounds: Dict[str, float],
) -> Tuple[float, float]:
    cw_avail = bounds["right"] - bounds["left"]
    ch_avail = bounds["bottom"] - bounds["top"]
    hx = min(0.5 * cw_avail, 0.5 * crop_w_norm)
    # Preserve portrait Y focus up to ~18% zoom headroom; FFmpeg clamps final crop inside active bounds
    hy = min(0.42 * ch_avail, 0.5 * crop_h_norm)
    cx_c = _clamp(cx, bounds["left"] + hx, bounds["right"] - hx)
    cy_c = _clamp(cy, bounds["top"] + hy, bounds["bottom"] - hy)
    return cx_c, cy_c


def _gaussian_smooth_1d(vals: List[float], sigma: float) -> List[float]:
    n = len(vals)
    if n <= 2 or sigma <= 0.1:
        return list(vals)
    radius = max(1, int(math.ceil(2.2 * sigma)))
    weights = [math.exp(-(k * k) / (2.0 * sigma * sigma)) for k in range(-radius, radius + 1)]
    out: List[float] = []
    for i in range(n):
        acc = 0.0
        w_sum = 0.0
        for k in range(-radius, radius + 1):
            j = min(n - 1, max(0, i + k))
            w = weights[k + radius]
            acc += vals[j] * w
            w_sum += w
        out.append(acc / w_sum)
    return out


def _smooth_shot_trajectory(
    raw_pts: List[Dict[str, float]],
    fps: float,
    crop_w_norm: float,
    crop_h_norm: float,
    bounds: Dict[str, float],
) -> List[Dict[str, Any]]:
    """
    Produce natural camera-operator trajectory within a single continuous shot:
    1. 3-point median outlier removal
    2. Virtual tripod deadzone hysteresis (eliminates micro-shake)
    3. Zero-phase Gaussian glide
    4. Speed clamping & safe boundary clamping
    """
    if not raw_pts:
        return []
    n = len(raw_pts)
    xs = [p["cx"] for p in raw_pts]
    ys = [p["cy"] for p in raw_pts]

    # 1. Median spike removal
    if n >= 3:
        xs_med = [xs[0]] + [statistics.median(xs[i - 1 : i + 2]) for i in range(1, n - 1)] + [xs[-1]]
        ys_med = [ys[0]] + [statistics.median(ys[i - 1 : i + 2]) for i in range(1, n - 1)] + [ys[-1]]
    else:
        xs_med, ys_med = xs, ys

    # 2. Split sub-segments across deliberate separated-speaker switches inside a continuous shot
    switch_thr = crop_w_norm * 0.72
    sub_starts = [0]
    for i in range(1, n):
        if abs(xs_med[i] - xs_med[i - 1]) > switch_thr and (i - sub_starts[-1]) >= 2:
            sub_starts.append(i)
    sub_ranges = [
        (sub_starts[k], sub_starts[k + 1] if k + 1 < len(sub_starts) else n)
        for k in range(len(sub_starts))
    ]

    dead_x = max(0.014, crop_w_norm * 0.055)
    dead_y = max(0.025, crop_h_norm * 0.08)
    sigma = max(0.9, fps * 0.30)
    max_step_x = 0.52 / max(1.0, fps)
    max_step_y = 0.35 / max(1.0, fps)
    safe_margin_x = crop_w_norm * 0.20

    out: List[Dict[str, Any]] = []
    for sub_idx, (sa, sb) in enumerate(sub_ranges):
        seg_x = xs_med[sa:sb]
        seg_y = ys_med[sa:sb]
        hold_x = [seg_x[0]]
        hold_y = [seg_y[0]]
        for j in range(1, len(seg_x)):
            cx_cur = hold_x[-1]
            cy_cur = hold_y[-1]
            if abs(seg_x[j] - cx_cur) > dead_x:
                cx_cur = seg_x[j]
            if abs(seg_y[j] - cy_cur) > dead_y:
                cy_cur = seg_y[j]
            hold_x.append(cx_cur)
            hold_y.append(cy_cur)

        sm_x = _gaussian_smooth_1d(hold_x, sigma)
        sm_y = _gaussian_smooth_1d(hold_y, sigma)

        vel_x = [sm_x[0]]
        vel_y = [sm_y[0]]
        for j in range(1, len(sm_x)):
            dx = _clamp(sm_x[j] - vel_x[-1], -max_step_x, max_step_x)
            dy = _clamp(sm_y[j] - vel_y[-1], -max_step_y, max_step_y)
            nx = vel_x[-1] + dx
            ny = vel_y[-1] + dy
            if abs(seg_x[j] - nx) > safe_margin_x:
                nx = seg_x[j] - math.copysign(safe_margin_x, seg_x[j] - nx)
            vel_x.append(nx)
            vel_y.append(ny)

        for j in range(len(seg_x)):
            g_pt = raw_pts[sa + j]
            cx_c, cy_c = _clamp_point(vel_x[j], vel_y[j], crop_w_norm, crop_h_norm, bounds)
            out.append({
                "t": round(float(g_pt["t"]), 3),
                "cx": round(float(cx_c), 4),
                "cy": round(float(cy_c), 4),
                "z": 1.0,
                "cut": (sub_idx == 0 and j == 0) or (sub_idx > 0 and j == 0),
            })
    return out


def _rdp_simplify_shot(shot_kfs: List[Dict[str, Any]], eps: float = 0.005) -> List[Dict[str, Any]]:
    """Ramer-Douglas-Peucker simplification keeping shot endpoints and cut flags exact."""
    if len(shot_kfs) <= 2:
        return shot_kfs

    def _perp_dist(pt: Dict[str, Any], a: Dict[str, Any], b: Dict[str, Any]) -> float:
        dt = b["t"] - a["t"]
        if abs(dt) < 1e-6:
            return math.hypot(pt["cx"] - a["cx"], pt["cy"] - a["cy"])
        u = (pt["t"] - a["t"]) / dt
        ix = a["cx"] + u * (b["cx"] - a["cx"])
        iy = a["cy"] + u * (b["cy"] - a["cy"])
        return max(abs(pt["cx"] - ix), abs(pt["cy"] - iy))

    first, last = shot_kfs[0], shot_kfs[-1]
    best_i = -1
    best_d = 0.0
    for i in range(1, len(shot_kfs) - 1):
        d = _perp_dist(shot_kfs[i], first, last)
        if d > best_d:
            best_d = d
            best_i = i

    if best_d > eps and best_i > 0:
        left = _rdp_simplify_shot(shot_kfs[: best_i + 1], eps)
        right = _rdp_simplify_shot(shot_kfs[best_i:], eps)
        return left[:-1] + right
    return [first, last]


def analyze_clip_framing(
    video_path: str,
    start_time: float,
    end_time: float,
    aspect_ratio: str = "9:16",
    max_samples: int = 80,
    src_w: Optional[int] = None,
    src_h: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Analyze [start_time, end_time] and compute cut-aware, smoothed subject tracking
    keyframes + static black-bar content bounds + representative fallback center.
    """
    dur = max(0.5, float(end_time) - float(start_time))
    default_kf = [{"t": 0.0, "cx": 0.5, "cy": 0.38, "z": 1.0, "cut": True}]
    fallback = {
        "speaker_x_norm": 0.5,
        "speaker_y_norm": 0.38,
        "face_detected": False,
        "face_ratio": 0.0,
        "sample_count": 0,
        "content_bounds": {"left": 0.0, "right": 1.0, "top": 0.0, "bottom": 1.0},
        "keyframes": default_kf,
        "shots_count": 1,
        "multi_speaker": False,
        "avoid_extra_zoom": False,
    }

    try:
        frames, fps, src_w, src_h = _extract_frames_pipe(
            video_path=video_path,
            start_time=start_time,
            duration=dur,
            target_w=384,
            max_samples=max_samples,
            src_w=src_w,
            src_h=src_h,
        )
        if not frames:
            return fallback

        ah, aw = frames[0].shape[:2]
        grays = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]
        bounds = _detect_static_content_bounds(frames)

        # Normalized crop size relative to full source dimensions
        tgt_ar = {"9:16": 9.0 / 16.0, "1:1": 1.0, "16:9": 16.0 / 9.0}.get(aspect_ratio, 9.0 / 16.0)
        src_ar = src_w / max(1.0, float(src_h))
        ch_norm = bounds["bottom"] - bounds["top"]
        cw_norm = bounds["right"] - bounds["left"]
        active_ar = (src_ar * cw_norm) / max(0.05, ch_norm)

        if tgt_ar <= active_ar:
            crop_h_norm = ch_norm
            crop_w_norm = min(cw_norm, ch_norm * tgt_ar / max(0.05, src_ar))
        else:
            crop_w_norm = cw_norm
            crop_h_norm = min(ch_norm, cw_norm * src_ar / max(0.05, tgt_ar))

        cuts = _detect_scene_cuts(frames)
        detector = _FaceDetector(aw, ah)

        all_keyframes: List[Dict[str, Any]] = []
        total_face_hits = 0
        any_multi = False
        no_zoom_frames = 0
        total_pts = 0

        shot_ranges = [
            (cuts[i], cuts[i + 1] if i + 1 < len(cuts) else len(frames))
            for i in range(len(cuts))
        ]

        for s_idx, (a, b) in enumerate(shot_ranges):
            raw_pts, hits, is_multi = _plan_shot_targets(
                frames=frames,
                grays=grays,
                shot_start=a,
                shot_end=b,
                fps=fps,
                detector=detector,
                bounds=bounds,
                crop_w_norm=crop_w_norm,
                crop_h_norm=crop_h_norm,
            )
            total_face_hits += hits
            any_multi = any_multi or is_multi
            total_pts += len(raw_pts)
            no_zoom_frames += sum(1 for pt in raw_pts if pt.get("allow_zoom", 1.0) < 0.5)
            smoothed = _smooth_shot_trajectory(raw_pts, fps, crop_w_norm, crop_h_norm, bounds)
            # Simplify each continuous sub-segment without collapsing internal speaker-switch cuts
            split_idx = [i for i, k in enumerate(smoothed) if k.get("cut") and i > 0]
            sub_cuts = [0] + split_idx + [len(smoothed)]
            simplified: List[Dict[str, Any]] = []
            for k in range(len(sub_cuts) - 1):
                part = _rdp_simplify_shot(smoothed[sub_cuts[k] : sub_cuts[k + 1]], eps=0.005)
                if part:
                    if k > 0:
                        part[0]["cut"] = True
                    simplified.extend(part)
            if simplified:
                # Ensure shot starts cleanly at exact t_cut timestamp
                simplified[0]["t"] = round(a / fps, 3)
                simplified[0]["cut"] = s_idx > 0
                if len(simplified) == 1:
                    end_t = round(min(dur, max(simplified[0]["t"] + 0.05, (b - 1) / fps)), 3)
                    simplified.append({**simplified[0], "t": end_t, "cut": False})
                all_keyframes.extend(simplified)

        if not all_keyframes:
            all_keyframes = default_kf
        else:
            all_keyframes[0]["t"] = 0.0
            all_keyframes[0]["cut"] = False
            # Extend final keyframe smoothly to end of clip duration
            last_kf = all_keyframes[-1]
            if last_kf["t"] < dur - 0.05:
                all_keyframes.append({**last_kf, "t": round(dur, 3), "cut": False})

        rep_x = round(float(statistics.median([kf["cx"] for kf in all_keyframes])), 3)
        rep_y = round(float(statistics.median([kf["cy"] for kf in all_keyframes])), 3)
        avoid_zoom = (no_zoom_frames / max(1, total_pts)) > 0.30

        return {
            "speaker_x_norm": rep_x,
            "speaker_y_norm": rep_y,
            "face_detected": total_face_hits > 0,
            "face_ratio": round(total_face_hits / max(1, len(frames)), 2),
            "sample_count": len(frames),
            "content_bounds": bounds,
            "keyframes": all_keyframes,
            "shots_count": len(shot_ranges),
            "multi_speaker": any_multi,
            "avoid_extra_zoom": avoid_zoom,
        }
    except Exception:
        return fallback


def detect_speaker_center(
    video_path: str,
    start_time: float,
    end_time: float,
    samples: int = 160,
    aspect_ratio: str = "9:16",
) -> Dict[str, Any]:
    """
    Compatibility wrapper returning speaker_x_norm, face metrics, and full framing
    keyframes so callers get dynamic smart tracking while preserving old signature.
    """
    return analyze_clip_framing(
        video_path=video_path,
        start_time=start_time,
        end_time=end_time,
        aspect_ratio=aspect_ratio,
        max_samples=max(40, int(samples)),
    )
