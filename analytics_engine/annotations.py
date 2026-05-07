"""Annotation-level analytics: confidence, overlap, density, missing detector,
time estimates, and augmentation hints."""

import numpy as np

from analytics_engine.loader import DatasetCtx


def _density_bucket(v: int) -> str:
    if v == 0: return "0"
    if v <= 2: return "1-2"
    if v <= 5: return "3-5"
    if v <= 10: return "6-10"
    if v <= 20: return "11-20"
    if v <= 50: return "21-50"
    return "51+"


def compute(ctx: DatasetCtx, classes_out: dict, bboxes_out: dict) -> dict:
    """Compute annotation-level metrics.

    Caller must guarantee ctx.anns is non-empty (the public endpoint short-circuits
    earlier when the project has no annotations).

    Depends on outputs from `classes` and `bboxes` modules for augmentation hints.

    Returns public keys:
        annotation_count, annotated_images, unannotated_images,
        avg_per_image, max_per_image,
        confidence_avg, low_confidence_count, low_confidence_images,
        overlap_duplicates, confidence_distribution, class_avg_areas,
        annotations_per_image_dist, missing_annotations, missing_threshold,
        annotation_time_estimate, augmentation_suggestions
    """
    # Confidence
    confidences = [a["confidence"] for a in ctx.anns]
    low_conf_count = sum(1 for c in confidences if 0 < c < 0.4)
    low_conf_images = set()
    for a in ctx.anns:
        if 0 < a["confidence"] < 0.4:
            low_conf_images.add(a["image_id"])

    # Overlap detection (per image)
    overlap_count = 0
    for img_id, img_list in ctx.img_anns.items():
        for i in range(len(img_list)):
            for j in range(i + 1, len(img_list)):
                a1 = img_list[i]
                a2 = img_list[j]
                x1 = max(a1["bbox_x"], a2["bbox_x"])
                y1 = max(a1["bbox_y"], a2["bbox_y"])
                x2 = min(a1["bbox_x"] + a1["bbox_w"], a2["bbox_x"] + a2["bbox_w"])
                y2 = min(a1["bbox_y"] + a1["bbox_h"], a2["bbox_y"] + a2["bbox_h"])
                inter = max(0, x2 - x1) * max(0, y2 - y1)
                union = a1["bbox_w"] * a1["bbox_h"] + a2["bbox_w"] * a2["bbox_h"] - inter
                if union > 0 and inter / union > 0.8:
                    overlap_count += 1

    # Annotations per image stats
    ann_per_img = ctx.annotated_counts
    unannotated = len(ctx.null_images)

    # Confidence distribution histogram (10 buckets)
    conf_buckets = [0] * 10
    for c in confidences:
        if c > 0:
            idx = min(9, int(c * 10))
            conf_buckets[idx] += 1
    conf_distribution = [{"range": f"{i * 10}-{i * 10 + 10}%", "count": conf_buckets[i]} for i in range(10)]

    # Per-class average area (uses class_areas computed in bboxes module)
    class_areas = bboxes_out["_class_areas"]
    class_avg_areas = []
    for cn, areas_list in class_areas.items():
        class_avg_areas.append({
            "name": cn,
            "avg_area": round(sum(areas_list) / len(areas_list), 1),
            "count": len(areas_list),
        })
    class_avg_areas.sort(key=lambda x: -x["count"])

    # Annotation density histogram (all images, includes 0)
    ann_per_img_hist = {}
    for v in ctx.all_counts:
        b = _density_bucket(v)
        ann_per_img_hist[b] = ann_per_img_hist.get(b, 0) + 1

    # Missing annotation detector
    missing_threshold = 0
    missing_images = []
    if ctx.annotated_counts:
        median = float(np.median(ctx.annotated_counts))
        mean = float(np.mean(ctx.annotated_counts))
        std = float(np.std(ctx.annotated_counts))
        missing_threshold = max(1, int(median * 0.3))
        if std > 0:
            missing_threshold = max(1, min(missing_threshold, int(mean - 2 * std)))
        for img_id, count in ctx.counts_by_id.items():
            if 0 < count <= missing_threshold:
                img = ctx.img_map.get(img_id, {})
                missing_images.append({
                    "image_id": img_id,
                    "filename": img.get("filename", ""),
                    "count": count,
                })
        missing_images.sort(key=lambda x: x["count"])

    # Annotation time estimate (hours)
    annotation_time = {
        "verify_hours": round((len(ctx.anns) * 6) / 3600, 2),
        "correct_hours": round((len(ctx.anns) * 15) / 3600, 2),
    }

    # Augmentation suggestions
    augmentations = []
    if bboxes_out["_tiny_small_ratio"] > 0.6:
        augmentations.append("Many small objects. Consider mosaic, random scale, and zoom-in crops.")
    if classes_out["imbalance_ratio"] > 10:
        augmentations.append("Class imbalance is high. Consider oversampling minority classes.")
    if ctx.null_ratio < 0.05:
        augmentations.append("Low negative image ratio. Add empty images to reduce false positives.")
    if bboxes_out["center_bias_ratio"] > 0.6:
        augmentations.append("Objects cluster near the center. Use random translate and crop.")
    if bboxes_out["resize_impact"]["below_5px_ratio"] > 0.05:
        augmentations.append("Many boxes become tiny at 640px. Consider higher training resolution.")
    if bboxes_out["aspect_ratio_outliers"] > 5:
        augmentations.append("Extreme aspect ratios detected. Review labels or add aspect-ratio jitter.")
    if not augmentations:
        augmentations.append("No strong augmentation gaps detected.")

    return {
        "annotation_count": len(ctx.anns),
        "annotated_images": len(ctx.annotated_counts),
        "unannotated_images": unannotated,
        "avg_per_image": round(sum(ann_per_img) / len(ann_per_img), 1) if ann_per_img else 0,
        "max_per_image": max(ann_per_img) if ann_per_img else 0,
        "confidence_avg": round(sum(confidences) / len(confidences), 3),
        "low_confidence_count": low_conf_count,
        "low_confidence_images": len(low_conf_images),
        "overlap_duplicates": overlap_count,
        "confidence_distribution": conf_distribution,
        "class_avg_areas": class_avg_areas,
        "annotations_per_image_dist": ann_per_img_hist,
        "missing_annotations": missing_images,
        "missing_threshold": missing_threshold,
        "annotation_time_estimate": annotation_time,
        "augmentation_suggestions": augmentations,
    }
