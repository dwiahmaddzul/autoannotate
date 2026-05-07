"""Build the analytics dataset context from raw db rows.

This module is the single entry point that converts sqlite3.Row results
into the structured DatasetCtx that all other analytics modules consume.
"""

from dataclasses import dataclass


@dataclass
class DatasetCtx:
    """Aggregated dataset state shared across analytics modules."""
    imgs: list                 # list[dict] from images table
    anns: list                 # list[dict] from annotations table
    img_map: dict              # img_id -> img dict
    img_anns: dict             # img_id -> list[ann dict]
    counts_by_id: dict         # img_id -> annotation count (int)
    all_counts: list           # list[int], includes zeros
    annotated_counts: list     # list[int], excludes zeros
    null_images: list          # list[img_id] with zero annotations
    null_ratio: float          # null_images / total_images, rounded


def build_dataset(imgs: list, anns: list) -> DatasetCtx:
    """Convert DB rows into the structured context analytics modules expect."""
    img_map = {img["id"]: dict(img) for img in imgs}
    img_anns = {img_id: [] for img_id in img_map}
    for a in anns:
        img_anns[a["image_id"]].append(dict(a))

    counts_by_id = {img_id: len(lst) for img_id, lst in img_anns.items()}
    all_counts = list(counts_by_id.values())
    annotated_counts = [c for c in all_counts if c > 0]
    null_images = [img_id for img_id, c in counts_by_id.items() if c == 0]
    null_ratio = round(len(null_images) / len(imgs), 4) if imgs else 0

    return DatasetCtx(
        imgs=[dict(img) for img in imgs],
        anns=[dict(a) for a in anns],
        img_map=img_map,
        img_anns=img_anns,
        counts_by_id=counts_by_id,
        all_counts=all_counts,
        annotated_counts=annotated_counts,
        null_images=null_images,
        null_ratio=null_ratio,
    )
