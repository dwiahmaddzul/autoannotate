"""Class-level analytics: distribution, imbalance, co-occurrence matrix."""

from analytics_engine.loader import DatasetCtx


def compute(ctx: DatasetCtx) -> dict:
    """Compute class-level metrics.

    Returns a dict with these public keys:
        class_distribution      list[{"name", "count"}], sorted desc by count
        imbalance_ratio         float, max_count / min_count
        imbalance_warning       bool, True when imbalance_ratio > 10
        cooccurrence            {"labels": [...], "matrix": [[...]]}

    Internal-only key (consumed by other modules, stripped before response):
        _class_order            list[str], same as cooccurrence.labels
    """
    # Class distribution + imbalance
    class_counts = {}
    for a in ctx.anns:
        n = a["category_name"]
        class_counts[n] = class_counts.get(n, 0) + 1
    counts_list = sorted(class_counts.items(), key=lambda x: -x[1])
    class_order = [n for n, _ in counts_list]
    max_c, min_c = counts_list[0][1], counts_list[-1][1]
    imbalance_ratio = round(max_c / min_c, 1) if min_c > 0 else float("inf")
    imbalance_warning = imbalance_ratio > 10

    # Co-occurrence matrix
    idx_map = {name: i for i, name in enumerate(class_order)}
    co_matrix = [[0 for _ in class_order] for _ in class_order]
    for img_id, img_list in ctx.img_anns.items():
        classes = sorted({a["category_name"] for a in img_list if a.get("category_name") in idx_map})
        idxs = [idx_map[c] for c in classes]
        for i in range(len(idxs)):
            for j in range(i, len(idxs)):
                co_matrix[idxs[i]][idxs[j]] += 1
                if i != j:
                    co_matrix[idxs[j]][idxs[i]] += 1

    return {
        "class_distribution": [{"name": n, "count": c} for n, c in counts_list],
        "imbalance_ratio": imbalance_ratio,
        "imbalance_warning": imbalance_warning,
        "cooccurrence": {"labels": class_order, "matrix": co_matrix},
        "_class_order": class_order,
    }
