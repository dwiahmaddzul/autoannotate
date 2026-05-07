"""Bbox-level analytics: sizes, ratios, spatial heatmap, quality, resize impact, image dimensions."""

import numpy as np

from analytics_engine.loader import DatasetCtx


def _size_bucket(area):
    if area < 1024: return "tiny (<32²)"
    if area < 9216: return "small (32-96²)"
    if area < 65536: return "medium (96-256²)"
    return "large (>256²)"


def _short_side_bucket(v: int) -> str:
    if v < 400: return "0-399"
    if v < 800: return "400-799"
    if v < 1200: return "800-1199"
    return "1200+"


def compute(ctx: DatasetCtx) -> dict:
    """Compute all bbox-level metrics.

    Caller must guarantee ctx.anns is non-empty (the public endpoint short-circuits
    earlier when the project has no annotations). Average computations divide by
    len() unguarded, matching original behaviour.

    Returns public keys:
        size_distribution, avg_bbox_area, avg_bbox_w, avg_bbox_h,
        aspect_ratio_outliers, spatial_heatmap, aspect_ratios_sample,
        center_bias_ratio, bbox_quality, resize_impact,
        image_size_stats, image_size_distribution

    Internal-only keys (consumed by other modules):
        _class_areas            dict[class_name -> list[area]]
        _tiny_small_ratio       float, used by augmentation suggestions
    """
    # Bbox size distribution + ratios
    areas = []
    widths = []
    heights = []
    ratios = []
    centers_x = []
    centers_y = []
    class_areas = {}
    bbox_area_ratios = []
    too_large_count = 0
    too_small_count = 0

    for a in ctx.anns:
        w, h = a["bbox_w"], a["bbox_h"]
        area = w * h
        areas.append(area)
        widths.append(w)
        heights.append(h)
        ratios.append(round(w / h, 2) if h > 0 else 0)
        centers_x.append(a["bbox_x"] + w / 2)
        centers_y.append(a["bbox_y"] + h / 2)

        cn = a["category_name"]
        if cn not in class_areas:
            class_areas[cn] = []
        class_areas[cn].append(area)

        img = ctx.img_map.get(a["image_id"])
        if img:
            img_area = max(1.0, float(img["width"]) * float(img["height"]))
            ratio = area / img_area
            bbox_area_ratios.append(ratio)
            if ratio > 0.5:
                too_large_count += 1
            if ratio < 0.001:
                too_small_count += 1

    # Size buckets
    size_dist = {}
    for a in areas:
        b = _size_bucket(a)
        size_dist[b] = size_dist.get(b, 0) + 1

    tiny_small_ratio = 0.0
    if areas:
        ts = size_dist.get("tiny (<32²)", 0) + size_dist.get("small (32-96²)", 0)
        tiny_small_ratio = ts / len(areas)

    # Aspect ratio outliers (> 4:1 or < 1:4)
    ar_outliers = sum(1 for r in ratios if r > 4 or r < 0.25)

    # Spatial heatmap (10x10 grid normalized)
    heatmap = [[0] * 10 for _ in range(10)]
    center_bias_ratio = 0.0
    if ctx.imgs:
        ref_w = ctx.imgs[0]["width"] or 1
        ref_h = ctx.imgs[0]["height"] or 1
        center_hits = 0
        for cx, cy in zip(centers_x, centers_y):
            gx = min(9, int(cx / ref_w * 10))
            gy = min(9, int(cy / ref_h * 10))
            if 0 <= gx < 10 and 0 <= gy < 10:
                heatmap[gy][gx] += 1
            if 0.3 * ref_w <= cx <= 0.7 * ref_w and 0.3 * ref_h <= cy <= 0.7 * ref_h:
                center_hits += 1
        center_bias_ratio = center_hits / max(1, len(centers_x))

    # Bbox quality score
    total_anns = max(1, len(ctx.anns))
    too_large_ratio = too_large_count / total_anns
    too_small_ratio = too_small_count / total_anns
    bbox_quality_score = max(0, int(100 - (too_large_ratio * 120) - (too_small_ratio * 80)))

    bbox_quality = {
        "avg_ratio": round(float(np.mean(bbox_area_ratios)) if bbox_area_ratios else 0, 5),
        "too_large_count": too_large_count,
        "too_small_count": too_small_count,
        "too_large_ratio": round(too_large_ratio, 4),
        "too_small_ratio": round(too_small_ratio, 4),
        "quality_score": bbox_quality_score,
    }

    # Resize impact (assume letterbox to 640)
    target_size = 640
    small_5 = 0
    small_8 = 0
    for a in ctx.anns:
        img = ctx.img_map.get(a["image_id"])
        if not img:
            continue
        iw = img.get("width", 0) or 1
        ih = img.get("height", 0) or 1
        scale = min(target_size / iw, target_size / ih)
        nw = a["bbox_w"] * scale
        nh = a["bbox_h"] * scale
        if max(nw, nh) < 5:
            small_5 += 1
        if max(nw, nh) < 8:
            small_8 += 1

    resize_impact = {
        "target": target_size,
        "below_5px": small_5,
        "below_8px": small_8,
        "below_5px_ratio": round(small_5 / total_anns, 4),
        "below_8px_ratio": round(small_8 / total_anns, 4),
    }

    # Image dimensions
    widths_img = [img["width"] for img in ctx.imgs if img["width"]]
    heights_img = [img["height"] for img in ctx.imgs if img["height"]]

    size_buckets = {}
    for img in ctx.imgs:
        short_side = min(img["width"], img["height"]) if img["width"] and img["height"] else 0
        b = _short_side_bucket(short_side)
        size_buckets[b] = size_buckets.get(b, 0) + 1

    size_bucket_order = ["0-399", "400-799", "800-1199", "1200+"]
    image_size_distribution = [
        {"bucket": b, "count": size_buckets.get(b, 0)} for b in size_bucket_order
    ]

    image_size_stats = {
        "min_w": int(min(widths_img)) if widths_img else 0,
        "max_w": int(max(widths_img)) if widths_img else 0,
        "avg_w": round(float(np.mean(widths_img)), 1) if widths_img else 0,
        "min_h": int(min(heights_img)) if heights_img else 0,
        "max_h": int(max(heights_img)) if heights_img else 0,
        "avg_h": round(float(np.mean(heights_img)), 1) if heights_img else 0,
    }

    return {
        "size_distribution": [{"bucket": k, "count": v} for k, v in sorted(size_dist.items())],
        "avg_bbox_area": round(sum(areas) / len(areas), 1),
        "avg_bbox_w": round(sum(widths) / len(widths), 1),
        "avg_bbox_h": round(sum(heights) / len(heights), 1),
        "aspect_ratio_outliers": ar_outliers,
        "spatial_heatmap": heatmap,
        "aspect_ratios_sample": ratios[:200],
        "center_bias_ratio": round(center_bias_ratio, 3),
        "bbox_quality": bbox_quality,
        "resize_impact": resize_impact,
        "image_size_stats": image_size_stats,
        "image_size_distribution": image_size_distribution,
        "_class_areas": class_areas,
        "_tiny_small_ratio": tiny_small_ratio,
    }
