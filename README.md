# AutoAnnotate

Web-based auto-annotation tool for object detection datasets. Upload your model and class file, batch-annotate images or video frames, refine in a canvas editor, then export as COCO JSON with stratified train/valid/test splits.

Built for solo researchers and small teams who want a fast, local-first alternative to cloud annotation services. No accounts, no quotas, your data stays on your machine.

> ⚠️ **Status**: Active development. Single-user, no auth. Production deployments should add appropriate access controls.

---

## Features

**Annotation**
- Multi-project workspace with per-project model + class file
- Auto-annotate on upload (images + video frame extraction)
- Canvas editor: draw / select / move / resize / delete bboxes
- Smart-select toggle, hover dimming, rubber-band multi-select
- Undo / redo (40 steps), zoom + pan, keyboard shortcuts
- Auto-suggest labels via IoU match against previous annotations
- Custom labels per project (beyond model's base classes)

**Models supported**
- RF-DETR (Small, Medium, Base)
- YOLOv8, YOLOv11
- Per-project model loading — swap on project switch

**Dataset analytics**
- Health score, class imbalance, bbox quality, spatial heatmap
- Co-occurrence matrix, train/valid/test split preview
- Resize-impact analysis, missing-annotation detector
- On-demand brightness distribution + dHash duplicate scan
- Export readiness checklist with status pills

**Export**
- COCO JSON, stratified by primary class
- Configurable train/valid/test ratios
- Single-file ZIP with annotations + images per split

---

## Quick start

### Requirements
- Python 3.12+
- (Optional but recommended) NVIDIA GPU with CUDA for faster inference
- ~500 MB free disk per project (depends on dataset size)

### Install

```bash
git clone https://github.com/dwiahmaddzul/autoannotate.git
cd autoannotate
python -m venv venv
# Windows
venv\Scripts\activate
# macOS/Linux
source venv/bin/activate
pip install -r requirements.txt
```

### Run

```bash
python -m uvicorn app:app --reload
```

Open <http://localhost:8000> in your browser.

### First project

1. Click **New Project** on the dashboard.
2. Upload your model weights (`.pth` for RF-DETR, `.pt` for YOLO) and a `classes.txt` file (one class name per line — see `sample-data/classes.example.txt`).
3. Upload images or a video file. Auto-annotation runs in the background.
4. Click any image to open the editor, refine bboxes, save.
5. Click **Analytics** for dataset health insights.
6. Click **Export** when ready — choose train/valid/test ratios, download a zipped COCO dataset.

---

## Project structure

```
autoannotate/
├── app.py                      # FastAPI backend (main entrypoint)
├── analytics_engine/           # Modular analytics computation
│   ├── loader.py
│   ├── classes.py
│   ├── bboxes.py
│   ├── annotations.py
│   ├── splits.py
│   └── readiness.py
├── templates/
│   ├── dashboard.html          # Project list + create/clone/import
│   ├── editor.html             # Canvas annotation editor
│   └── analytics.html          # Per-project dataset health
├── static/                     # Frontend assets (ES Modules)
│   ├── css/
│   └── js/analytics/
├── sample-data/
│   └── classes.example.txt
├── requirements.txt
└── data/                       # SQLite + per-project artifacts (gitignored)
    └── {project_id}/
        ├── images/
        ├── frames/
        └── model/
```

---

## Tech stack

- **Backend**: FastAPI + SQLite (WAL mode) + raw SQL (no ORM)
- **Frontend**: Vanilla HTML / CSS / JS — no build step, no framework
- **ML**: PyTorch + OpenCV; RF-DETR via `rfdetr` package, YOLO via `ultralytics`
- **Data persistence**: One SQLite database, per-project file storage on disk

---

## Roadmap

**Done**
- ✅ Multi-project + SQLite persistence
- ✅ Per-project model upload (RF-DETR + YOLO)
- ✅ Canvas editor (zoom, pan, undo, multi-select, smart-select)
- ✅ Auto-suggest, batch re-annotate, copy from previous image
- ✅ Tier 1/2 analytics (modular, full-page)
- ✅ Train/Valid/Test stratified export
- ✅ Brightness + duplicate detection (on-demand)

**Planned**
- ⏳ Tier 3 analytics: embedding visualization (t-SNE/UMAP), hardness scoring, confusion matrix
- ⏳ Multi-format export: YOLO `.txt`, Pascal VOC XML, ready-to-train Colab notebook
- ⏳ Polygon / segmentation support
- ⏳ Editor extras: minimap, crosshair guides, review mode
- ⏳ Project-level export/import for backup or sharing

---

## Contributing

Issues and pull requests welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and conventions.

---

## License

[MIT](LICENSE) © 2026 Dwi Ahmad Dzulhijjah
