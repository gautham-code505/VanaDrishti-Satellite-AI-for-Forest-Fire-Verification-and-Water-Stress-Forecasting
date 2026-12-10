"""Model card for a retrained fire verifier (markdown), written next to its bundle and sent to the Model Room."""

from __future__ import annotations


def _f(x, nd: int = 3) -> str:
    return "n/a" if x is None else f"{x:.{nd}f}"


def make_card(m: dict) -> str:
    live, cand = m["cv"]["live"], m["cv"]["candidate"]
    lab = m["labels"]
    lines = [
        f"# {m['version']}",
        "",
        f"Trained {m['trainedAt']} from `{m['baseVersion']}`'s recipe plus field verdicts."
        + (" **Dry run: synthetic data, not for the paper.**" if m.get("dryRun") else ""),
        "",
        "## Training data",
        f"- Satellite (dNBR) labels: {lab['dnbr']} ({lab['dnbrFire']} fire)",
        f"- Field verdict labels: {lab['field']} ({lab['fieldFire']} fire, {lab['field'] - lab['fieldFire']} no fire); "
        f"{lab['fieldNoFeatures']} skipped (no stored model inputs), {lab['dropped']['conflict']} dropped as conflicts, "
        f"{lab['dropped']['cannotReach']} could-not-reach",
        "",
        "## Cross-validation (leave one reserve out, satellite labels only)",
        "| | ROC-AUC | PR-AUC | Brier |",
        "|---|---|---|---|",
        f"| Live recipe | {_f(live['roc_auc'])} | {_f(live['pr_auc'])} | {_f(live['brier'])} |",
        f"| Candidate | {_f(cand['roc_auc'])} | {_f(cand['pr_auc'])} | {_f(cand['brier'])} |",
        "",
        f"ROC-AUC change: **{m['cvAucDelta']:+.3f}** (the gate allows at most −0.020).",
        "",
        "## How it is judged",
        "It now runs in shadow: it scores every new detection but is never shown. The Model Room compares it with the",
        "live model on field verdicts filed after today, which it never trained on. Promotion needs at least 30 such",
        "labels (8 of each class), a lower Brier score with a 95% interval above zero, and no ROC-AUC drop above 0.02.",
        "",
        "## Known limits",
        "- Field verdicts come from patrols that chose where to go: they are not a random sample of detections.",
        "- Satellite labels are a proxy (burn scar after the fire), not ground truth.",
        "- Weather inputs are coarse (ERA5-Land ~9 km).",
    ]
    return "\n".join(lines) + "\n"
