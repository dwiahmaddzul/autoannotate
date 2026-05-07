"""Analytics engine for project dataset health.

Modules:
    loader      — Build DatasetCtx from raw db rows.
    classes     — Class distribution, imbalance, co-occurrence.
    bboxes      — Bbox sizes, ratios, heatmap, quality, resize impact, image dims.
    annotations — Confidence, overlap, density, missing, time, augmentation hints.
    splits      — Train/Valid/Test split preview formatting.
    readiness   — Readiness checklist + health score (cross-module summary).
"""

from analytics_engine import (
    loader,
    classes,
    bboxes,
    annotations,
    splits,
    readiness,
)

__all__ = ["loader", "classes", "bboxes", "annotations", "splits", "readiness"]
