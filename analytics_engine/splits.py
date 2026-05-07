"""Train/Valid/Test split preview formatting.

The actual split logic (`_normalize_split_ratios` + `_split_by_primary_class`)
lives in app.py because the export endpoint also depends on it. This module is
purely a formatter: given a pre-computed splits dict, produce the preview
structure consumed by the analytics frontend.
"""


def compute_preview(splits_dict: dict, train_ratio: float, valid_ratio: float,
                    test_ratio: float, class_order: list) -> dict:
    """Format a split preview from a pre-computed splits dict.

    Parameters:
        splits_dict     output of `_split_by_primary_class` — keys "train",
                        "valid", "test", values list of {"image", "annotations"}.
        train/valid/test_ratio  normalized ratios, used purely for echoing back.
        class_order     ordered class names from the classes module — controls
                        the row order of the per-class breakdown.

    Returns:
        {"split_preview": {ratios, image_counts, null_images, class_distribution,
                           missing_classes}}
    """
    split_class_counts = {"train": {}, "valid": {}, "test": {}}
    split_image_counts = {k: len(v) for k, v in splits_dict.items()}
    split_null_images = {"train": 0, "valid": 0, "test": 0}
    for sn, items in splits_dict.items():
        for item in items:
            if not item["annotations"]:
                split_null_images[sn] += 1
            for ann in item["annotations"]:
                name = ann.get("category_name", "")
                split_class_counts[sn][name] = split_class_counts[sn].get(name, 0) + 1

    split_rows = []
    missing_split_classes = []
    for name in class_order:
        row = {
            "name": name,
            "train": split_class_counts["train"].get(name, 0),
            "valid": split_class_counts["valid"].get(name, 0),
            "test": split_class_counts["test"].get(name, 0),
        }
        split_rows.append(row)
        missing = [sn for sn in ["train", "valid", "test"] if row[sn] == 0]
        if missing:
            missing_split_classes.append({"name": name, "missing": missing})

    return {
        "split_preview": {
            "ratios": {"train": train_ratio, "valid": valid_ratio, "test": test_ratio},
            "image_counts": split_image_counts,
            "null_images": split_null_images,
            "class_distribution": split_rows,
            "missing_classes": missing_split_classes,
        }
    }
