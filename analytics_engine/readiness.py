"""Readiness checklist + overall health score.

Run last in the analytics pipeline because it consumes outputs from every
other module to produce a cross-cutting summary of dataset export readiness.
"""

from analytics_engine.loader import DatasetCtx


def compute(ctx: DatasetCtx, classes_out: dict, bboxes_out: dict,
            annots_out: dict, splits_out: dict) -> dict:
    """Build the readiness checklist and compute the overall health score.

    Returns:
        {
            "readiness_checklist": list of {"name", "status", "detail"},
            "health_score": int 0..100
        }
    """
    null_ratio = ctx.null_ratio
    imbalance_warning = classes_out["imbalance_warning"]
    imbalance_ratio = classes_out["imbalance_ratio"]
    split_preview = splits_out["split_preview"]
    low_conf_count = annots_out["low_confidence_count"]
    unannotated = annots_out["unannotated_images"]
    overlap_count = annots_out["overlap_duplicates"]
    too_small_ratio = bboxes_out["bbox_quality"]["too_small_ratio"]
    too_large_ratio = bboxes_out["bbox_quality"]["too_large_ratio"]
    resize_impact = bboxes_out["resize_impact"]
    missing_images = annots_out["missing_annotations"]
    ar_outliers = bboxes_out["aspect_ratio_outliers"]

    readiness = []

    def add_check(name: str, status: str, detail: str):
        readiness.append({"name": name, "status": status, "detail": detail})

    if 0.05 <= null_ratio <= 0.10:
        add_check("Null image ratio", "ok", f"{round(null_ratio * 100, 1)}% (target 5-10%)")
    elif null_ratio < 0.05:
        add_check("Null image ratio", "warn", f"{round(null_ratio * 100, 1)}% (too low)")
    else:
        add_check("Null image ratio", "warn", f"{round(null_ratio * 100, 1)}% (too high)")

    add_check(
        "Class balance",
        "ok" if not imbalance_warning else "warn",
        f"imbalance {imbalance_ratio}:1",
    )

    add_check(
        "Split coverage",
        "ok" if not split_preview["missing_classes"] else "warn",
        f"missing in {len(split_preview['missing_classes'])} classes",
    )

    low_conf_ratio = low_conf_count / max(1, len(ctx.anns))
    add_check(
        "Low-confidence annotations",
        "ok" if low_conf_ratio <= 0.1 else "warn",
        f"{round(low_conf_ratio * 100, 1)}% below 40%",
    )

    unannotated_ratio = unannotated / len(ctx.imgs)
    add_check(
        "Unannotated images",
        "ok" if unannotated_ratio <= 0.3 else "warn",
        f"{round(unannotated_ratio * 100, 1)}% unannotated",
    )

    add_check(
        "BBox quality",
        "ok" if (too_small_ratio <= 0.05 and too_large_ratio <= 0.02) else "warn",
        f"small {round(too_small_ratio * 100, 1)}% / large {round(too_large_ratio * 100, 1)}%",
    )

    add_check(
        "Resize impact",
        "ok" if resize_impact["below_5px_ratio"] <= 0.05 else "warn",
        f"{round(resize_impact['below_5px_ratio'] * 100, 1)}% boxes <5px",
    )

    add_check(
        "Missing annotations",
        "ok" if not missing_images else "warn",
        f"{len(missing_images)} images below threshold",
    )

    add_check(
        "Duplicate images",
        "unknown",
        "Run duplicate scan",
    )

    # Health score
    health_score = max(0, 100
        - (20 if imbalance_warning else 0)
        - min(20, overlap_count * 2)
        - min(15, int(low_conf_count / max(1, len(ctx.anns)) * 100))
        - (15 if unannotated > len(ctx.imgs) * 0.3 else 0)
        - min(10, ar_outliers))

    return {
        "readiness_checklist": readiness,
        "health_score": health_score,
    }
