#!/usr/bin/env python3
"""
AutoAnnotate — FastAPI Backend
Multi-model per-project support: RF-DETR, YOLOv8, YOLOv11, YOLO-World
"""

import cv2
import numpy as np
import torch
import json
import uuid
import io
import os
import sqlite3
import zipfile
import random
import shutil
import logging
from pathlib import Path
from typing import List, Optional
from datetime import datetime
from contextlib import contextmanager
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Request
from fastapi.responses import HTMLResponse, FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import uvicorn

from analytics_engine import (
    loader as analytics_loader,
    classes as analytics_classes,
    bboxes as analytics_bboxes,
    annotations as analytics_annotations,
    splits as analytics_splits,
    readiness as analytics_readiness,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="AutoAnnotate")

BASE_DIR = Path(__file__).parent
DATA_DIR = BASE_DIR / "data"
TEMPLATE_DIR = BASE_DIR / "templates"
STATIC_DIR = BASE_DIR / "static"
DB_PATH = DATA_DIR / "autoannotate.db"
DATA_DIR.mkdir(exist_ok=True)

if STATIC_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

SUPPORTED_MODELS = {
    "rfdetr_small": "RF-DETR Small",
    "rfdetr_medium": "RF-DETR Medium",
    "rfdetr_base": "RF-DETR Base",
    "yolov8": "YOLOv8",
    "yolov11": "YOLOv11",
}

# ── Model Manager ──────────────────────────────────────────────────

class ModelManager:
    """Load/cache one model at a time per project. Swap on project switch."""

    def __init__(self):
        self.current_project_id = None
        self.model = None
        self.class_names = []
        self.model_type = None
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    def get_class_names(self):
        return self.class_names

    def is_loaded(self, project_id: str) -> bool:
        return self.current_project_id == project_id and self.model is not None

    def load_for_project(self, project_id: str, model_type: str,
                         model_path: str, class_path: str) -> bool:
        if self.is_loaded(project_id):
            return True

        # Unload previous
        self.unload()

        if not os.path.exists(model_path):
            logger.error(f"Model file not found: {model_path}")
            return False
        if not os.path.exists(class_path):
            logger.error(f"Class file not found: {class_path}")
            return False

        # Load classes
        with open(class_path, "r", encoding="utf-8") as f:
            self.class_names = [line.strip() for line in f if line.strip()]

        try:
            if model_type in ("rfdetr_small", "rfdetr_medium", "rfdetr_base"):
                self.model = self._load_rfdetr(model_type, model_path)
            elif model_type in ("yolov8", "yolov11"):
                self.model = self._load_yolo(model_path)
            else:
                logger.error(f"Unsupported model type: {model_type}")
                return False

            self.model_type = model_type
            self.current_project_id = project_id
            logger.info(f"[MODEL] Loaded {model_type} for project {project_id} "
                        f"— {len(self.class_names)} classes on {self.device}")
            return True

        except Exception as e:
            logger.error(f"Failed to load model: {e}")
            self.unload()
            return False

    def _load_rfdetr(self, model_type, model_path):
        if model_type == "rfdetr_small":
            from rfdetr import RFDETRSmall
            m = RFDETRSmall(num_classes=len(self.class_names),
                            pretrain_weights=model_path)
        elif model_type == "rfdetr_medium":
            from rfdetr import RFDETRMedium
            m = RFDETRMedium(num_classes=len(self.class_names),
                             pretrain_weights=model_path)
        else:
            from rfdetr import RFDETRBase
            m = RFDETRBase(num_classes=len(self.class_names),
                           pretrain_weights=model_path)
        m.optimize_for_inference()
        m.model.model.to(self.device)
        m.model.model.eval()
        return m

    def _load_yolo(self, model_path):
        from ultralytics import YOLO
        m = YOLO(model_path)
        return m

    def unload(self):
        if self.model is not None:
            del self.model
            self.model = None
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        self.current_project_id = None
        self.class_names = []
        self.model_type = None

    def predict(self, image_path: str, confidence: float = 0.5) -> list:
        if self.model is None:
            return []

        img = cv2.imread(image_path)
        if img is None:
            return []

        if self.model_type in ("rfdetr_small", "rfdetr_base"):
            return self._predict_rfdetr(img, confidence)
        elif self.model_type in ("yolov8", "yolov11"):
            return self._predict_yolo(img, confidence)
        return []

    def _predict_rfdetr(self, img, confidence):
        rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        detections = self.model.predict(rgb, threshold=confidence)
        results = []
        if detections is not None and hasattr(detections, "xyxy") and len(detections.xyxy) > 0:
            for i in range(len(detections.xyxy)):
                x1, y1, x2, y2 = detections.xyxy[i]
                conf = float(detections.confidence[i])
                cls_id = int(detections.class_id[i])
                cls_name = self.class_names[cls_id] if cls_id < len(self.class_names) else f"Unknown_{cls_id}"
                results.append({
                    "bbox": [float(x1), float(y1), float(x2 - x1), float(y2 - y1)],
                    "category_id": cls_id,
                    "category_name": cls_name,
                    "confidence": round(conf, 3),
                })
        return results

    def _predict_yolo(self, img, confidence):
        preds = self.model.predict(img, conf=confidence, verbose=False)
        results = []
        for r in preds:
            if r.boxes is None:
                continue
            for box in r.boxes:
                x1, y1, x2, y2 = box.xyxy[0].tolist()
                conf = float(box.conf[0])
                cls_id = int(box.cls[0])
                cls_name = self.class_names[cls_id] if cls_id < len(self.class_names) else f"Unknown_{cls_id}"
                results.append({
                    "bbox": [x1, y1, x2 - x1, y2 - y1],
                    "category_id": cls_id,
                    "category_name": cls_name,
                    "confidence": round(conf, 3),
                })
        return results


model_mgr = ModelManager()


# ── Database ───────────────────────────────────────────────────────

@contextmanager
def get_db():
    conn = sqlite3.connect(str(DB_PATH), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    with get_db() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT DEFAULT '',
                color TEXT DEFAULT '#4f8cff',
                model_type TEXT DEFAULT 'rfdetr_small',
                model_path TEXT DEFAULT '',
                class_path TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS images (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                filename TEXT NOT NULL,
                path TEXT NOT NULL,
                width INTEGER NOT NULL,
                height INTEGER NOT NULL,
                source TEXT DEFAULT 'upload',
                created_at TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS annotations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                image_id TEXT NOT NULL,
                category_id INTEGER NOT NULL,
                category_name TEXT NOT NULL,
                bbox_x REAL NOT NULL,
                bbox_y REAL NOT NULL,
                bbox_w REAL NOT NULL,
                bbox_h REAL NOT NULL,
                confidence REAL DEFAULT 1.0,
                FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_images_project ON images(project_id);
            CREATE INDEX IF NOT EXISTS idx_annotations_image ON annotations(image_id);

            CREATE TABLE IF NOT EXISTS custom_labels (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id TEXT NOT NULL,
                category_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
                UNIQUE(project_id, category_id),
                UNIQUE(project_id, name)
            );

            CREATE INDEX IF NOT EXISTS idx_custom_labels_project ON custom_labels(project_id);
        """)

        # Migration: add columns if missing (for existing DBs)
        cols = [r[1] for r in db.execute("PRAGMA table_info(projects)").fetchall()]
        if "model_type" not in cols:
            db.execute("ALTER TABLE projects ADD COLUMN model_type TEXT DEFAULT 'rfdetr_small'")
            db.execute("ALTER TABLE projects ADD COLUMN model_path TEXT DEFAULT ''")
            db.execute("ALTER TABLE projects ADD COLUMN class_path TEXT DEFAULT ''")

    logger.info("Database initialized")


def ensure_model_for_project(project_id: str):
    """Load project's model if not already loaded. Returns (ok, class_names)."""
    if model_mgr.is_loaded(project_id):
        return True

    with get_db() as db:
        proj = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj:
            return False

    return model_mgr.load_for_project(
        project_id, proj["model_type"], proj["model_path"], proj["class_path"]
    )


# ── Startup ────────────────────────────────────────────────────────

@app.on_event("startup")
async def startup():
    init_db()
    logger.info(f"Device: {model_mgr.device}")
    logger.info(f"Supported models: {list(SUPPORTED_MODELS.keys())}")


# ── Pages ──────────────────────────────────────────────────────────

@app.get("/", response_class=HTMLResponse)
async def dashboard_page():
    return (TEMPLATE_DIR / "dashboard.html").read_text(encoding="utf-8")

@app.get("/project/{project_id}", response_class=HTMLResponse)
async def editor_page(project_id: str):
    return (TEMPLATE_DIR / "editor.html").read_text(encoding="utf-8")

@app.get("/project/{project_id}/analytics", response_class=HTMLResponse)
async def analytics_page(project_id: str):
    return (TEMPLATE_DIR / "analytics.html").read_text(encoding="utf-8")


# ── API: Status ────────────────────────────────────────────────────

@app.get("/api/status")
async def get_status():
    return {
        "model_loaded": model_mgr.model is not None,
        "current_project": model_mgr.current_project_id,
        "model_type": model_mgr.model_type,
        "num_classes": len(model_mgr.class_names),
        "device": str(model_mgr.device),
        "supported_models": SUPPORTED_MODELS,
    }

@app.get("/api/classes")
async def get_classes():
    return {"classes": model_mgr.get_class_names()}

@app.get("/api/supported-models")
async def get_supported_models():
    return {"models": SUPPORTED_MODELS}


# ── API: Labels ────────────────────────────────────────────────────

def get_base_classes(db, project_id: str) -> list:
    proj = db.execute("SELECT class_path FROM projects WHERE id=?", (project_id,)).fetchone()
    if not proj or not proj["class_path"] or not os.path.exists(proj["class_path"]):
        return model_mgr.get_class_names() if model_mgr.is_loaded(project_id) else []
    with open(proj["class_path"], "r", encoding="utf-8") as f:
        return [line.strip() for line in f if line.strip()]


def get_merged_labels(db, project_id: str) -> list:
    base = get_base_classes(db, project_id)
    labels = [{"category_id": i, "name": name, "source": "model"} for i, name in enumerate(base)]
    customs = db.execute(
        "SELECT category_id, name FROM custom_labels WHERE project_id=? ORDER BY category_id",
        (project_id,),
    ).fetchall()
    for row in customs:
        labels.append({"category_id": row["category_id"], "name": row["name"], "source": "custom"})
    return labels


@app.get("/api/projects/{project_id}/labels")
async def get_labels(project_id: str):
    with get_db() as db:
        proj = db.execute("SELECT id FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj:
            raise HTTPException(404)
        labels = get_merged_labels(db, project_id)
        base = get_base_classes(db, project_id)
    return {"labels": labels, "base_count": len(base)}


@app.post("/api/projects/{project_id}/labels")
async def add_label(project_id: str, request: Request):
    body = await request.json()
    name = body.get("name", "").strip()
    if not name:
        raise HTTPException(400, "Label name required")

    with get_db() as db:
        proj = db.execute("SELECT id FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj:
            raise HTTPException(404)

        existing = db.execute(
            "SELECT id FROM custom_labels WHERE project_id=? AND LOWER(name)=LOWER(?)",
            (project_id, name),
        ).fetchone()
        if existing:
            raise HTTPException(409, "Label already exists")

        base = get_base_classes(db, project_id)
        if name.lower() in [c.lower() for c in base]:
            raise HTTPException(409, "Label already exists in base model classes")

        max_custom = db.execute(
            "SELECT MAX(category_id) FROM custom_labels WHERE project_id=?",
            (project_id,),
        ).fetchone()[0]
        next_id = max(len(base), (max_custom or len(base) - 1) + 1)

        db.execute(
            "INSERT INTO custom_labels (project_id, category_id, name) VALUES (?,?,?)",
            (project_id, next_id, name),
        )
        db.execute("UPDATE projects SET updated_at=? WHERE id=?",
                    (datetime.now().isoformat(), project_id))

    return {"category_id": next_id, "name": name}


@app.delete("/api/projects/{project_id}/labels/{category_id}")
async def delete_label(project_id: str, category_id: int):
    with get_db() as db:
        base = get_base_classes(db, project_id)
        if category_id < len(base):
            raise HTTPException(400, "Cannot delete base model classes")
        row = db.execute(
            "SELECT id FROM custom_labels WHERE project_id=? AND category_id=?",
            (project_id, category_id),
        ).fetchone()
        if not row:
            raise HTTPException(404)
        db.execute("DELETE FROM custom_labels WHERE project_id=? AND category_id=?",
                    (project_id, category_id))
    return {"status": "deleted"}


# ── API: Projects ──────────────────────────────────────────────────

PROJECT_COLORS = [
    "#4f8cff", "#34d399", "#fbbf24", "#f87171", "#a78bfa",
    "#f472b6", "#38bdf8", "#fb923c", "#84cc16", "#e879f9",
]

@app.get("/api/projects")
async def list_projects():
    with get_db() as db:
        rows = db.execute("SELECT * FROM projects ORDER BY updated_at DESC").fetchall()
        projects = []
        for r in rows:
            img_count = db.execute("SELECT COUNT(*) FROM images WHERE project_id=?", (r["id"],)).fetchone()[0]
            ann_count = db.execute(
                "SELECT COUNT(*) FROM annotations a JOIN images i ON a.image_id=i.id WHERE i.project_id=?",
                (r["id"],)
            ).fetchone()[0]
            projects.append({
                **dict(r),
                "image_count": img_count,
                "annotation_count": ann_count,
                "model_label": SUPPORTED_MODELS.get(r["model_type"], r["model_type"]),
            })
    return {"projects": projects}


@app.post("/api/projects")
async def create_project(
    name: str = Form(...),
    description: str = Form(""),
    model_type: str = Form("rfdetr_small"),
    model_file: UploadFile = File(...),
    class_file: UploadFile = File(...),
):
    name = name.strip()
    if not name:
        raise HTTPException(400, "Project name required")
    if model_type not in SUPPORTED_MODELS:
        raise HTTPException(400, f"Unsupported model type. Use: {list(SUPPORTED_MODELS.keys())}")

    project_id = uuid.uuid4().hex[:10]
    now = datetime.now().isoformat()
    color = random.choice(PROJECT_COLORS)

    proj_dir = DATA_DIR / project_id
    (proj_dir / "images").mkdir(parents=True, exist_ok=True)
    (proj_dir / "frames").mkdir(exist_ok=True)
    (proj_dir / "model").mkdir(exist_ok=True)

    # Save model file
    model_ext = Path(model_file.filename).suffix.lower()
    model_save = proj_dir / "model" / f"weights{model_ext}"
    content = await model_file.read()
    model_save.write_bytes(content)

    # Save class file
    class_save = proj_dir / "model" / "classes.txt"
    content = await class_file.read()
    class_save.write_bytes(content)

    with get_db() as db:
        db.execute(
            "INSERT INTO projects VALUES (?,?,?,?,?,?,?,?,?)",
            (project_id, name, description, color, model_type,
             str(model_save), str(class_save), now, now),
        )

    logger.info(f"[PROJECT] Created: {name} ({project_id}) — {model_type}")
    return {"id": project_id, "name": name, "model_type": model_type}


@app.get("/api/projects/{project_id}")
async def get_project(project_id: str):
    with get_db() as db:
        row = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(404)
        img_count = db.execute("SELECT COUNT(*) FROM images WHERE project_id=?", (project_id,)).fetchone()[0]
        ann_count = db.execute(
            "SELECT COUNT(*) FROM annotations a JOIN images i ON a.image_id=i.id WHERE i.project_id=?",
            (project_id,)
        ).fetchone()[0]
    return {
        **dict(row),
        "image_count": img_count,
        "annotation_count": ann_count,
        "model_label": SUPPORTED_MODELS.get(row["model_type"], row["model_type"]),
    }


@app.put("/api/projects/{project_id}")
async def update_project(project_id: str, request: Request):
    body = await request.json()
    with get_db() as db:
        row = db.execute("SELECT id FROM projects WHERE id=?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(404)
        updates, params = [], []
        for field in ["name", "description", "color"]:
            if field in body:
                updates.append(f"{field}=?")
                params.append(body[field])
        if updates:
            updates.append("updated_at=?")
            params.append(datetime.now().isoformat())
            params.append(project_id)
            db.execute(f"UPDATE projects SET {','.join(updates)} WHERE id=?", params)
    return {"status": "ok"}


@app.delete("/api/projects/{project_id}")
async def delete_project(project_id: str):
    with get_db() as db:
        row = db.execute("SELECT id FROM projects WHERE id=?", (project_id,)).fetchone()
        if not row:
            raise HTTPException(404)
        db.execute("DELETE FROM projects WHERE id=?", (project_id,))

    if model_mgr.current_project_id == project_id:
        model_mgr.unload()

    proj_dir = DATA_DIR / project_id
    if proj_dir.exists():
        shutil.rmtree(proj_dir, ignore_errors=True)
    return {"status": "deleted"}


# ── API: Load model for project ───────────────────────────────────

@app.post("/api/projects/{project_id}/load-model")
async def load_project_model(project_id: str):
    ok = ensure_model_for_project(project_id)
    if not ok:
        raise HTTPException(500, "Failed to load model")
    return {
        "status": "ok",
        "model_type": model_mgr.model_type,
        "num_classes": len(model_mgr.class_names),
        "device": str(model_mgr.device),
    }


# ── API: Images ───────────────────────────────────────────────────

@app.get("/api/projects/{project_id}/images")
async def list_images(project_id: str):
    with get_db() as db:
        rows = db.execute("SELECT * FROM images WHERE project_id=? ORDER BY created_at ASC", (project_id,)).fetchall()
        images = []
        for r in rows:
            ann_count = db.execute("SELECT COUNT(*) FROM annotations WHERE image_id=?", (r["id"],)).fetchone()[0]
            images.append({
                "image_id": r["id"], "filename": r["filename"],
                "width": r["width"], "height": r["height"],
                "source": r["source"], "num_annotations": ann_count,
            })
    return {"images": images}

@app.get("/api/image/{image_id}")
async def serve_image(image_id: str):
    with get_db() as db:
        row = db.execute("SELECT path FROM images WHERE id=?", (image_id,)).fetchone()
        if not row: raise HTTPException(404)
    return FileResponse(row["path"])

@app.delete("/api/image/{image_id}")
async def delete_image(image_id: str):
    with get_db() as db:
        row = db.execute("SELECT path, project_id FROM images WHERE id=?", (image_id,)).fetchone()
        if not row: raise HTTPException(404)
        db.execute("DELETE FROM images WHERE id=?", (image_id,))
        db.execute("UPDATE projects SET updated_at=? WHERE id=?",
                    (datetime.now().isoformat(), row["project_id"]))
    Path(row["path"]).unlink(missing_ok=True)
    return {"status": "deleted"}


# ── API: Upload Images ────────────────────────────────────────────

@app.post("/api/projects/{project_id}/upload-images")
async def upload_images(
    project_id: str,
    files: List[UploadFile] = File(...),
    confidence: float = Form(0.5),
):
    ok = ensure_model_for_project(project_id)
    if not ok:
        raise HTTPException(503, "Failed to load model for this project")

    proj_img_dir = DATA_DIR / project_id / "images"
    proj_img_dir.mkdir(parents=True, exist_ok=True)
    valid_ext = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".tif", ".tiff"}
    results = []
    now = datetime.now().isoformat()

    for file in files:
        ext = Path(file.filename).suffix.lower()
        if ext not in valid_ext: continue

        image_id = uuid.uuid4().hex[:10]
        save_path = proj_img_dir / f"{image_id}{ext}"
        content = await file.read()
        save_path.write_bytes(content)

        img = cv2.imread(str(save_path))
        if img is None:
            save_path.unlink(missing_ok=True)
            continue
        h, w = img.shape[:2]

        annotations = model_mgr.predict(str(save_path), confidence)

        with get_db() as db:
            db.execute("INSERT INTO images VALUES (?,?,?,?,?,?,?,?)",
                        (image_id, project_id, file.filename, str(save_path), w, h, "upload", now))
            for ann in annotations:
                bx, by, bw, bh = ann["bbox"]
                db.execute(
                    "INSERT INTO annotations (image_id,category_id,category_name,bbox_x,bbox_y,bbox_w,bbox_h,confidence) VALUES (?,?,?,?,?,?,?,?)",
                    (image_id, ann["category_id"], ann["category_name"], bx, by, bw, bh, ann["confidence"]))
            db.execute("UPDATE projects SET updated_at=? WHERE id=?", (now, project_id))

        results.append({"image_id": image_id, "filename": file.filename,
                         "width": w, "height": h, "num_annotations": len(annotations)})

    return {"uploaded": len(results), "images": results}


# ── API: Upload Video ─────────────────────────────────────────────

@app.post("/api/projects/{project_id}/upload-video")
async def upload_video(
    project_id: str,
    file: UploadFile = File(...),
    frame_interval: int = Form(30),
    confidence: float = Form(0.5),
):
    ok = ensure_model_for_project(project_id)
    if not ok:
        raise HTTPException(503, "Failed to load model for this project")

    proj_frame_dir = DATA_DIR / project_id / "frames"
    proj_frame_dir.mkdir(parents=True, exist_ok=True)

    tmp_video = DATA_DIR / project_id / file.filename
    content = await file.read()
    tmp_video.write_bytes(content)

    cap = cv2.VideoCapture(str(tmp_video))
    if not cap.isOpened():
        tmp_video.unlink(missing_ok=True)
        raise HTTPException(400, "Cannot open video")

    fps = cap.get(cv2.CAP_PROP_FPS)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    results = []
    frame_count = 0
    stem = Path(file.filename).stem
    now = datetime.now().isoformat()

    while True:
        ret, frame = cap.read()
        if not ret: break
        frame_count += 1
        if frame_count % frame_interval != 0: continue

        image_id = uuid.uuid4().hex[:10]
        fname = f"{stem}_frame{frame_count:06d}.jpg"
        fpath = proj_frame_dir / fname
        cv2.imwrite(str(fpath), frame)
        h, w = frame.shape[:2]

        annotations = model_mgr.predict(str(fpath), confidence)

        with get_db() as db:
            db.execute("INSERT INTO images VALUES (?,?,?,?,?,?,?,?)",
                        (image_id, project_id, fname, str(fpath), w, h, "video", now))
            for ann in annotations:
                bx, by, bw, bh = ann["bbox"]
                db.execute(
                    "INSERT INTO annotations (image_id,category_id,category_name,bbox_x,bbox_y,bbox_w,bbox_h,confidence) VALUES (?,?,?,?,?,?,?,?)",
                    (image_id, ann["category_id"], ann["category_name"], bx, by, bw, bh, ann["confidence"]))
            db.execute("UPDATE projects SET updated_at=? WHERE id=?", (now, project_id))

        results.append({"image_id": image_id, "filename": fname, "width": w, "height": h,
                         "num_annotations": len(annotations)})

    cap.release()
    tmp_video.unlink(missing_ok=True)
    return {"video": file.filename, "fps": round(fps, 2), "total_frames": total_frames,
            "extracted": len(results), "frame_interval": frame_interval, "images": results}


# ── API: Annotations ──────────────────────────────────────────────

@app.get("/api/annotations/{image_id}")
async def get_annotations(image_id: str):
    with get_db() as db:
        img = db.execute("SELECT * FROM images WHERE id=?", (image_id,)).fetchone()
        if not img: raise HTTPException(404)
        rows = db.execute("SELECT * FROM annotations WHERE image_id=? ORDER BY id", (image_id,)).fetchall()
    return {
        "image_id": image_id, "filename": img["filename"],
        "width": img["width"], "height": img["height"],
        "annotations": [{"id": r["id"], "bbox": [r["bbox_x"], r["bbox_y"], r["bbox_w"], r["bbox_h"]],
                          "category_id": r["category_id"], "category_name": r["category_name"],
                          "confidence": r["confidence"]} for r in rows],
    }

@app.put("/api/annotations/{image_id}")
async def update_annotations(image_id: str, request: Request):
    body = await request.json()
    anns = body.get("annotations", [])
    with get_db() as db:
        img = db.execute("SELECT project_id FROM images WHERE id=?", (image_id,)).fetchone()
        if not img: raise HTTPException(404)
        db.execute("DELETE FROM annotations WHERE image_id=?", (image_id,))
        for ann in anns:
            bbox = ann.get("bbox", [0, 0, 0, 0])
            db.execute(
                "INSERT INTO annotations (image_id,category_id,category_name,bbox_x,bbox_y,bbox_w,bbox_h,confidence) VALUES (?,?,?,?,?,?,?,?)",
                (image_id, ann.get("category_id", 0), ann.get("category_name", ""),
                 bbox[0], bbox[1], bbox[2], bbox[3], ann.get("confidence", 1.0)))
        db.execute("UPDATE projects SET updated_at=? WHERE id=?",
                    (datetime.now().isoformat(), img["project_id"]))
    return {"status": "ok", "count": len(anns)}


@app.post("/api/re-annotate/{image_id}")
async def re_annotate(image_id: str, request: Request):
    body = await request.json()
    confidence = body.get("confidence", 0.5)
    with get_db() as db:
        img = db.execute("SELECT * FROM images WHERE id=?", (image_id,)).fetchone()
        if not img: raise HTTPException(404)
    ensure_model_for_project(img["project_id"])
    if model_mgr.model is None:
        raise HTTPException(503)
    annotations = model_mgr.predict(img["path"], confidence)
    with get_db() as db:
        db.execute("DELETE FROM annotations WHERE image_id=?", (image_id,))
        for ann in annotations:
            bx, by, bw, bh = ann["bbox"]
            db.execute(
                "INSERT INTO annotations (image_id,category_id,category_name,bbox_x,bbox_y,bbox_w,bbox_h,confidence) VALUES (?,?,?,?,?,?,?,?)",
                (image_id, ann["category_id"], ann["category_name"], bx, by, bw, bh, ann["confidence"]))
    return {"image_id": image_id, "count": len(annotations)}


@app.post("/api/suggest-label/{image_id}")
async def suggest_label(image_id: str, request: Request):
    body = await request.json()
    user_bbox = body.get("bbox", [0, 0, 0, 0])
    with get_db() as db:
        img = db.execute("SELECT * FROM images WHERE id=?", (image_id,)).fetchone()
        if not img: raise HTTPException(404)
    ensure_model_for_project(img["project_id"])
    if model_mgr.model is None:
        raise HTTPException(503)
    detections = model_mgr.predict(img["path"], confidence=0.15)

    def iou_calc(a, b):
        ax1, ay1, ax2, ay2 = a[0], a[1], a[0]+a[2], a[1]+a[3]
        bx1, by1, bx2, by2 = b[0], b[1], b[0]+b[2], b[1]+b[3]
        inter = max(0, min(ax2,bx2)-max(ax1,bx1)) * max(0, min(ay2,by2)-max(ay1,by1))
        union = a[2]*a[3] + b[2]*b[3] - inter
        return inter/union if union > 0 else 0

    best, best_iou = None, 0.0
    for det in detections:
        s = iou_calc(user_bbox, det["bbox"])
        if s > best_iou: best_iou, best = s, det

    if best and best_iou > 0.2:
        return {"found": True, "category_id": best["category_id"],
                "category_name": best["category_name"],
                "confidence": best["confidence"], "iou": round(best_iou, 3)}
    return {"found": False}


# ── API: Export ────────────────────────────────────────────────────

def _normalize_split_ratios(
    split_ratio: Optional[float] = None,
    train_ratio: Optional[float] = None,
    valid_ratio: Optional[float] = None,
    test_ratio: Optional[float] = None,
):
    if train_ratio is None and valid_ratio is None and test_ratio is None:
        if split_ratio is not None:
            train = float(split_ratio)
            train = max(0.0, min(1.0, train))
            valid = max(0.0, 1.0 - train)
            test = 0.0
        else:
            train, valid, test = 0.8, 0.1, 0.1
    else:
        train = float(train_ratio or 0.0)
        valid = float(valid_ratio or 0.0)
        if test_ratio is None:
            test = max(0.0, 1.0 - train - valid)
        else:
            test = float(test_ratio)

    if train < 0 or valid < 0 or test < 0:
        raise HTTPException(400, "Split ratios must be >= 0")

    total = train + valid + test
    if total <= 0:
        raise HTTPException(400, "Invalid split ratios")

    if abs(total - 1.0) > 0.001:
        train /= total
        valid /= total
        test /= total

    return train, valid, test


def _split_by_primary_class(all_data: list, train_ratio: float, valid_ratio: float,
                            test_ratio: float, seed: int = 42):
    rng = random.Random(seed)
    groups = {}
    for item in all_data:
        anns = item.get("annotations", [])
        if not anns:
            key = "__empty__"
        else:
            counts = {}
            for a in anns:
                name = a.get("category_name", "")
                counts[name] = counts.get(name, 0) + 1
            key = max(counts.items(), key=lambda x: x[1])[0]
        groups.setdefault(key, []).append(item)

    splits = {"train": [], "valid": [], "test": []}
    for items in groups.values():
        rng.shuffle(items)
        n = len(items)
        train_n = int(round(n * train_ratio))
        valid_n = int(round(n * valid_ratio))
        if train_n + valid_n > n:
            overflow = train_n + valid_n - n
            if valid_n >= overflow:
                valid_n -= overflow
            else:
                overflow -= valid_n
                valid_n = 0
                train_n = max(0, train_n - overflow)
        test_n = n - train_n - valid_n

        splits["train"].extend(items[:train_n])
        splits["valid"].extend(items[train_n:train_n + valid_n])
        if test_n > 0:
            splits["test"].extend(items[train_n + valid_n:])

    return splits

@app.get("/api/projects/{project_id}/export")
async def export_coco(
    project_id: str,
    split_ratio: Optional[float] = None,
    train_ratio: Optional[float] = None,
    valid_ratio: Optional[float] = None,
    test_ratio: Optional[float] = None,
    seed: int = 42,
):
    with get_db() as db:
        proj = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj: raise HTTPException(404)
        img_rows = db.execute("SELECT * FROM images WHERE project_id=? ORDER BY created_at", (project_id,)).fetchall()
        if not img_rows: raise HTTPException(400, "No images")
        all_data = []
        for img in img_rows:
            anns = db.execute("SELECT * FROM annotations WHERE image_id=?", (img["id"],)).fetchall()
            all_data.append({"image": dict(img), "annotations": [dict(a) for a in anns]})
        merged = get_merged_labels(db, project_id)

    train_ratio, valid_ratio, test_ratio = _normalize_split_ratios(
        split_ratio=split_ratio,
        train_ratio=train_ratio,
        valid_ratio=valid_ratio,
        test_ratio=test_ratio,
    )
    splits = _split_by_primary_class(all_data, train_ratio, valid_ratio, test_ratio, seed)
    categories = [{"id": l["category_id"], "name": l["name"], "supercategory": "object"} for l in merged]

    zb = io.BytesIO()
    with zipfile.ZipFile(zb, "w", zipfile.ZIP_DEFLATED) as zf:
        for sn, items in splits.items():
            if not items: continue
            coco = {"info": {"description": f"{proj['name']} — {sn}"},
                    "images": [], "annotations": [], "categories": categories}
            iid, aid = 0, 0
            for item in items:
                iid += 1
                coco["images"].append({"id": iid, "file_name": item["image"]["filename"],
                                       "width": item["image"]["width"], "height": item["image"]["height"]})
                for ann in item["annotations"]:
                    aid += 1
                    coco["annotations"].append({
                        "id": aid, "image_id": iid, "category_id": ann["category_id"],
                        "bbox": [round(ann["bbox_x"],2), round(ann["bbox_y"],2),
                                 round(ann["bbox_w"],2), round(ann["bbox_h"],2)],
                        "area": round(ann["bbox_w"]*ann["bbox_h"], 2), "iscrowd": 0})
                if os.path.exists(item["image"]["path"]):
                    zf.write(item["image"]["path"], f"{sn}/images/{item['image']['filename']}")
            zf.writestr(f"{sn}/_annotations.coco.json", json.dumps(coco, indent=2, ensure_ascii=False))

    zb.seek(0)
    safe = proj["name"].replace(" ", "_").replace("/", "_")
    ep = DATA_DIR / project_id / f"{safe}_coco.zip"
    ep.write_bytes(zb.getvalue())
    return FileResponse(ep, media_type="application/zip", filename=f"{safe}_coco.zip")


@app.get("/api/projects/{project_id}/stats")
async def project_stats(project_id: str):
    with get_db() as db:
        proj = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj: raise HTTPException(404)
        ic = db.execute("SELECT COUNT(*) FROM images WHERE project_id=?", (project_id,)).fetchone()[0]
        ac = db.execute("SELECT COUNT(*) FROM annotations a JOIN images i ON a.image_id=i.id WHERE i.project_id=?", (project_id,)).fetchone()[0]
        cd = db.execute("SELECT a.category_name, COUNT(*) FROM annotations a JOIN images i ON a.image_id=i.id WHERE i.project_id=? GROUP BY a.category_name ORDER BY 2 DESC", (project_id,)).fetchall()

        # Images with/without annotations
        annotated = db.execute(
            "SELECT COUNT(DISTINCT i.id) FROM images i JOIN annotations a ON a.image_id=i.id WHERE i.project_id=?",
            (project_id,)
        ).fetchone()[0]

        # Confidence distribution buckets
        conf_dist = db.execute(
            """SELECT
                CASE
                    WHEN a.confidence >= 0.9 THEN '90-100'
                    WHEN a.confidence >= 0.7 THEN '70-89'
                    WHEN a.confidence >= 0.5 THEN '50-69'
                    WHEN a.confidence >= 0.3 THEN '30-49'
                    ELSE '0-29'
                END as bucket, COUNT(*)
               FROM annotations a JOIN images i ON a.image_id=i.id
               WHERE i.project_id=?
               GROUP BY bucket ORDER BY bucket DESC""", (project_id,)
        ).fetchall()

        # Avg annotations per image
        avg_ann = round(ac / ic, 1) if ic > 0 else 0

        # Bbox size stats
        size_stats = db.execute(
            """SELECT
                AVG(a.bbox_w * a.bbox_h) as avg_area,
                MIN(a.bbox_w * a.bbox_h) as min_area,
                MAX(a.bbox_w * a.bbox_h) as max_area,
                AVG(a.bbox_w) as avg_w,
                AVG(a.bbox_h) as avg_h
               FROM annotations a JOIN images i ON a.image_id=i.id
               WHERE i.project_id=?""", (project_id,)
        ).fetchone()

    return {
        "project": dict(proj),
        "image_count": ic,
        "annotation_count": ac,
        "annotated_images": annotated,
        "unannotated_images": ic - annotated,
        "avg_annotations_per_image": avg_ann,
        "class_distribution": [{"name": r[0], "count": r[1]} for r in cd],
        "confidence_distribution": [{"bucket": r[0], "count": r[1]} for r in conf_dist],
        "bbox_size": {
            "avg_area": round(size_stats["avg_area"] or 0, 1),
            "min_area": round(size_stats["min_area"] or 0, 1),
            "max_area": round(size_stats["max_area"] or 0, 1),
            "avg_width": round(size_stats["avg_w"] or 0, 1),
            "avg_height": round(size_stats["avg_h"] or 0, 1),
        },
        "model_type": SUPPORTED_MODELS.get(proj["model_type"], proj["model_type"]),
    }


# ── Clone Project ──────────────────────────────────────────────────

@app.post("/api/projects/{project_id}/clone")
async def clone_project(project_id: str, request: Request):
    body = await request.json()
    new_name = body.get("name", "").strip()

    with get_db() as db:
        proj = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj: raise HTTPException(404)

    if not new_name:
        new_name = f"{proj['name']} (copy)"

    new_id = uuid.uuid4().hex[:10]
    now = datetime.now().isoformat()
    new_dir = DATA_DIR / new_id
    (new_dir / "images").mkdir(parents=True, exist_ok=True)
    (new_dir / "frames").mkdir(exist_ok=True)
    (new_dir / "model").mkdir(exist_ok=True)

    # Copy model files
    src_model = DATA_DIR / project_id / "model"
    new_model_path = ""
    new_class_path = ""
    if src_model.exists():
        for f in src_model.iterdir():
            dst = new_dir / "model" / f.name
            shutil.copy2(f, dst)
            if f.suffix in (".pth", ".pt"):
                new_model_path = str(dst)
            if f.suffix == ".txt":
                new_class_path = str(dst)

    with get_db() as db:
        db.execute(
            "INSERT INTO projects VALUES (?,?,?,?,?,?,?,?,?)",
            (new_id, new_name, proj["description"], proj["color"],
             proj["model_type"], new_model_path, new_class_path, now, now)
        )
        # Copy custom labels
        labels = db.execute(
            "SELECT category_id, name FROM custom_labels WHERE project_id=?",
            (project_id,)
        ).fetchall()
        for lbl in labels:
            db.execute(
                "INSERT INTO custom_labels (project_id, category_id, name) VALUES (?,?,?)",
                (new_id, lbl["category_id"], lbl["name"])
            )

    logger.info(f"[PROJECT] Cloned {project_id} → {new_id} ({new_name})")
    return {"id": new_id, "name": new_name}


# ── Project Thumbnail ──────────────────────────────────────────────

@app.get("/api/projects/{project_id}/thumbnail")
async def project_thumbnail(project_id: str):
    with get_db() as db:
        row = db.execute(
            "SELECT path FROM images WHERE project_id=? ORDER BY created_at ASC LIMIT 1",
            (project_id,)
        ).fetchone()
    if not row or not os.path.exists(row["path"]):
        raise HTTPException(404)
    return FileResponse(row["path"])


# ── Import COCO JSON ──────────────────────────────────────────────

@app.post("/api/projects/{project_id}/import-coco")
async def import_coco(project_id: str, file: UploadFile = File(...)):
    with get_db() as db:
        proj = db.execute("SELECT id FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj: raise HTTPException(404)

    proj_dir = DATA_DIR / project_id
    tmp_zip = proj_dir / "import_tmp.zip"
    content = await file.read()
    tmp_zip.write_bytes(content)

    imported_imgs = 0
    imported_anns = 0
    now = datetime.now().isoformat()
    img_dir = proj_dir / "images"
    img_dir.mkdir(exist_ok=True)

    try:
        with zipfile.ZipFile(str(tmp_zip), "r") as zf:
            # Find COCO JSON files
            json_files = [n for n in zf.namelist() if n.endswith(".json")]
            if not json_files:
                raise HTTPException(400, "No JSON file found in zip")

            for jf in json_files:
                coco = json.loads(zf.read(jf))
                if "images" not in coco or "annotations" not in coco:
                    continue

                # Build category map
                cat_map = {}
                for cat in coco.get("categories", []):
                    cat_map[cat["id"]] = cat["name"]

                # Build image id → annotations map
                img_anns = {}
                for ann in coco["annotations"]:
                    iid = ann["image_id"]
                    if iid not in img_anns:
                        img_anns[iid] = []
                    img_anns[iid].append(ann)

                # Process images
                json_dir = str(Path(jf).parent)
                for img_info in coco["images"]:
                    fname = img_info["file_name"]
                    # Try to find image in zip
                    possible_paths = [
                        f"{json_dir}/images/{fname}",
                        f"{json_dir}/{fname}",
                        f"images/{fname}",
                        fname,
                    ]

                    img_data = None
                    for pp in possible_paths:
                        if pp in zf.namelist():
                            img_data = zf.read(pp)
                            break

                    if img_data is None:
                        continue

                    image_id = uuid.uuid4().hex[:10]
                    ext = Path(fname).suffix.lower() or ".jpg"
                    save_path = img_dir / f"{image_id}{ext}"
                    save_path.write_bytes(img_data)

                    w = img_info.get("width", 0)
                    h = img_info.get("height", 0)
                    if w == 0 or h == 0:
                        im = cv2.imread(str(save_path))
                        if im is not None:
                            h, w = im.shape[:2]

                    with get_db() as db:
                        db.execute("INSERT INTO images VALUES (?,?,?,?,?,?,?,?)",
                                    (image_id, project_id, fname, str(save_path), w, h, "import", now))

                        for ann in img_anns.get(img_info["id"], []):
                            bbox = ann.get("bbox", [0, 0, 0, 0])
                            cat_id = ann.get("category_id", 0)
                            cat_name = cat_map.get(cat_id, f"class_{cat_id}")
                            conf = ann.get("score", ann.get("confidence", 1.0))
                            db.execute(
                                "INSERT INTO annotations (image_id,category_id,category_name,bbox_x,bbox_y,bbox_w,bbox_h,confidence) VALUES (?,?,?,?,?,?,?,?)",
                                (image_id, cat_id, cat_name, bbox[0], bbox[1], bbox[2], bbox[3], conf))
                            imported_anns += 1

                        db.execute("UPDATE projects SET updated_at=? WHERE id=?", (now, project_id))

                    imported_imgs += 1

    finally:
        tmp_zip.unlink(missing_ok=True)

    logger.info(f"[IMPORT] {imported_imgs} images, {imported_anns} annotations into {project_id}")
    return {"imported_images": imported_imgs, "imported_annotations": imported_anns}


# ── Batch Re-annotate ──────────────────────────────────────────────

@app.post("/api/projects/{project_id}/batch-reannotate")
async def batch_reannotate(project_id: str, request: Request):
    body = await request.json()
    confidence = body.get("confidence", 0.5)

    ok = ensure_model_for_project(project_id)
    if not ok:
        raise HTTPException(503, "Failed to load model")

    with get_db() as db:
        imgs = db.execute(
            "SELECT * FROM images WHERE project_id=? ORDER BY created_at",
            (project_id,)
        ).fetchall()

    if not imgs:
        raise HTTPException(400, "No images")

    total = len(imgs)
    processed = 0
    total_anns = 0

    for img in imgs:
        annotations = model_mgr.predict(img["path"], confidence)
        with get_db() as db:
            db.execute("DELETE FROM annotations WHERE image_id=?", (img["id"],))
            for ann in annotations:
                bx, by, bw, bh = ann["bbox"]
                db.execute(
                    "INSERT INTO annotations (image_id,category_id,category_name,bbox_x,bbox_y,bbox_w,bbox_h,confidence) VALUES (?,?,?,?,?,?,?,?)",
                    (img["id"], ann["category_id"], ann["category_name"], bx, by, bw, bh, ann["confidence"]))
            total_anns += len(annotations)
        processed += 1

    with get_db() as db:
        db.execute("UPDATE projects SET updated_at=? WHERE id=?",
                    (datetime.now().isoformat(), project_id))

    logger.info(f"[BATCH] Re-annotated {processed} images, {total_anns} annotations")
    return {"processed": processed, "total_annotations": total_anns, "confidence": confidence}


@app.get("/api/projects/{project_id}/summary")
async def project_summary(project_id: str):
    """Lightweight health summary for dashboard cards."""
    with get_db() as db:
        proj = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj: raise HTTPException(404)
        img_count = db.execute("SELECT COUNT(*) FROM images WHERE project_id=?", (project_id,)).fetchone()[0]
        ann_count = db.execute(
            "SELECT COUNT(a.id) FROM annotations a JOIN images i ON a.image_id=i.id WHERE i.project_id=?",
            (project_id,)
        ).fetchone()[0]
        if ann_count == 0:
            return {"health_score": None, "warnings": 0, "image_count": img_count, "annotation_count": ann_count}

        # Quick health check
        anns = db.execute(
            "SELECT a.category_name, a.confidence, a.bbox_x, a.bbox_y, a.bbox_w, a.bbox_h, a.image_id FROM annotations a JOIN images i ON a.image_id=i.id WHERE i.project_id=?",
            (project_id,)
        ).fetchall()

    class_counts = {}
    low_conf = 0
    annotated_images = set()
    for a in anns:
        class_counts[a["category_name"]] = class_counts.get(a["category_name"], 0) + 1
        if 0 < a["confidence"] < 0.4: low_conf += 1
        annotated_images.add(a["image_id"])

    counts = list(class_counts.values())
    imbalance = (max(counts) / min(counts)) if min(counts) > 0 else float('inf')
    unannotated = img_count - len(annotated_images)
    warnings = 0
    if imbalance > 10: warnings += 1
    if low_conf > 5: warnings += 1
    if unannotated > img_count * 0.3: warnings += 1
    hs = max(0, 100 - (20 if imbalance > 10 else 0) - min(15, int(low_conf / max(1, ann_count) * 100)) - (15 if unannotated > img_count * 0.3 else 0))
    return {"health_score": hs, "warnings": warnings, "image_count": img_count, "annotation_count": ann_count}


@app.get("/api/projects/{project_id}/analytics")
async def project_analytics(
    project_id: str,
    train_ratio: float = 0.8,
    valid_ratio: float = 0.1,
    test_ratio: float = 0.1,
    seed: int = 42,
):
    """Comprehensive dataset health analytics. Orchestrates analytics_engine modules."""
    with get_db() as db:
        proj = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
        if not proj:
            raise HTTPException(404)

        imgs = db.execute("SELECT * FROM images WHERE project_id=?", (project_id,)).fetchall()
        anns = db.execute(
            "SELECT a.* FROM annotations a JOIN images i ON a.image_id=i.id WHERE i.project_id=?",
            (project_id,),
        ).fetchall()

    if not imgs:
        return {"empty": True, "image_count": 0}

    ctx = analytics_loader.build_dataset(imgs, anns)

    if not anns:
        return {
            "empty": True,
            "image_count": len(imgs),
            "null_images": len(ctx.null_images),
            "null_ratio": ctx.null_ratio,
        }

    # Independent modules
    classes_out = analytics_classes.compute(ctx)
    bboxes_out = analytics_bboxes.compute(ctx)
    annots_out = analytics_annotations.compute(ctx, classes_out, bboxes_out)

    # Split preview — split logic stays in app.py (shared with export endpoint)
    train_ratio_n, valid_ratio_n, test_ratio_n = _normalize_split_ratios(
        train_ratio=train_ratio,
        valid_ratio=valid_ratio,
        test_ratio=test_ratio,
    )
    all_data = []
    for img_id, img in ctx.img_map.items():
        all_data.append({"image": img, "annotations": ctx.img_anns.get(img_id, [])})
    splits_dict = _split_by_primary_class(all_data, train_ratio_n, valid_ratio_n, test_ratio_n, seed)
    splits_out = analytics_splits.compute_preview(
        splits_dict, train_ratio_n, valid_ratio_n, test_ratio_n, classes_out["_class_order"]
    )

    # Cross-module summary
    readiness_out = analytics_readiness.compute(ctx, classes_out, bboxes_out, annots_out, splits_out)

    # Final response — keys ordered to match the original endpoint exactly
    return {
        "empty": False,
        "image_count": len(imgs),
        "annotation_count": annots_out["annotation_count"],
        "annotated_images": annots_out["annotated_images"],
        "unannotated_images": annots_out["unannotated_images"],
        "avg_per_image": annots_out["avg_per_image"],
        "max_per_image": annots_out["max_per_image"],
        "class_distribution": classes_out["class_distribution"],
        "imbalance_ratio": classes_out["imbalance_ratio"],
        "imbalance_warning": classes_out["imbalance_warning"],
        "size_distribution": bboxes_out["size_distribution"],
        "avg_bbox_area": bboxes_out["avg_bbox_area"],
        "avg_bbox_w": bboxes_out["avg_bbox_w"],
        "avg_bbox_h": bboxes_out["avg_bbox_h"],
        "aspect_ratio_outliers": bboxes_out["aspect_ratio_outliers"],
        "spatial_heatmap": bboxes_out["spatial_heatmap"],
        "confidence_avg": annots_out["confidence_avg"],
        "low_confidence_count": annots_out["low_confidence_count"],
        "low_confidence_images": annots_out["low_confidence_images"],
        "overlap_duplicates": annots_out["overlap_duplicates"],
        "confidence_distribution": annots_out["confidence_distribution"],
        "class_avg_areas": annots_out["class_avg_areas"],
        "annotations_per_image_dist": annots_out["annotations_per_image_dist"],
        "aspect_ratios_sample": bboxes_out["aspect_ratios_sample"],
        "health_score": readiness_out["health_score"],
        "null_images": len(ctx.null_images),
        "null_ratio": ctx.null_ratio,
        "null_recommend_min": 0.05,
        "null_recommend_max": 0.10,
        "bbox_quality": bboxes_out["bbox_quality"],
        "cooccurrence": classes_out["cooccurrence"],
        "split_preview": splits_out["split_preview"],
        "missing_annotations": annots_out["missing_annotations"],
        "missing_threshold": annots_out["missing_threshold"],
        "resize_impact": bboxes_out["resize_impact"],
        "image_size_stats": bboxes_out["image_size_stats"],
        "image_size_distribution": bboxes_out["image_size_distribution"],
        "augmentation_suggestions": annots_out["augmentation_suggestions"],
        "annotation_time_estimate": annots_out["annotation_time_estimate"],
        "readiness_checklist": readiness_out["readiness_checklist"],
        "center_bias_ratio": bboxes_out["center_bias_ratio"],
    }


@app.get("/api/projects/{project_id}/brightness")
async def project_brightness(project_id: str):
    """Brightness and contrast distribution (mean/std in grayscale)."""
    with get_db() as db:
        imgs = db.execute(
            "SELECT id, filename, path FROM images WHERE project_id=? ORDER BY created_at",
            (project_id,),
        ).fetchall()

    if not imgs:
        return {"empty": True, "image_count": 0}

    brightness_vals = []
    contrast_vals = []
    skipped = 0
    for img in imgs:
        im = cv2.imread(img["path"])
        if im is None:
            skipped += 1
            continue
        gray = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
        mean, std = cv2.meanStdDev(gray)
        brightness_vals.append(float(mean[0][0]))
        contrast_vals.append(float(std[0][0]))

    if not brightness_vals:
        return {"empty": True, "image_count": len(imgs), "processed": 0}

    b_buckets = [0] * 10
    for b in brightness_vals:
        idx = min(9, int(b / 256 * 10))
        b_buckets[idx] += 1

    c_buckets = [0] * 10
    for c in contrast_vals:
        idx = min(9, int(min(c, 128) / 128 * 10))
        c_buckets[idx] += 1

    return {
        "empty": False,
        "image_count": len(imgs),
        "processed": len(brightness_vals),
        "skipped": skipped,
        "brightness_avg": round(float(np.mean(brightness_vals)), 1),
        "contrast_avg": round(float(np.mean(contrast_vals)), 1),
        "brightness_distribution": [
            {"range": f"{i * 10}-{i * 10 + 10}%", "count": b_buckets[i]} for i in range(10)
        ],
        "contrast_distribution": [
            {"range": f"{i * 10}-{i * 10 + 10}%", "count": c_buckets[i]} for i in range(10)
        ],
    }


def _dhash(image, hash_size: int = 8) -> int:
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    resized = cv2.resize(gray, (hash_size + 1, hash_size))
    diff = resized[:, 1:] > resized[:, :-1]
    h = 0
    for v in diff.flatten():
        h = (h << 1) | int(v)
    return h


@app.get("/api/projects/{project_id}/duplicates")
async def project_duplicates(project_id: str, distance: int = 5):
    """Duplicate/near-duplicate detection using dHash."""
    with get_db() as db:
        imgs = db.execute(
            "SELECT id, filename, path FROM images WHERE project_id=? ORDER BY created_at",
            (project_id,),
        ).fetchall()

    if not imgs:
        return {"empty": True, "image_count": 0}

    distance = max(0, min(16, int(distance)))
    entries = []
    skipped = 0
    for img in imgs:
        im = cv2.imread(img["path"])
        if im is None:
            skipped += 1
            continue
        entries.append({
            "image_id": img["id"],
            "filename": img["filename"],
            "hash": _dhash(im),
        })

    if not entries:
        return {"empty": True, "image_count": len(imgs), "processed": 0}

    hash_map = {}
    for e in entries:
        hash_map.setdefault(e["hash"], []).append(e)

    exact_groups = []
    for h, items in hash_map.items():
        if len(items) > 1:
            exact_groups.append({
                "hash": str(h),
                "images": [{"image_id": i["image_id"], "filename": i["filename"]} for i in items],
            })

    buckets = {}
    near_pairs = []
    seen = set()
    for idx, e in enumerate(entries):
        h = e["hash"]
        candidates = set()
        for b in range(4):
            key = (b, (h >> (b * 16)) & 0xFFFF)
            for j in buckets.get(key, []):
                candidates.add(j)
        for j in candidates:
            if j == idx:
                continue
            h2 = entries[j]["hash"]
            dist = (h ^ h2).bit_count()
            if dist <= distance:
                a, b = (j, idx) if j < idx else (idx, j)
                keypair = (a, b)
                if keypair in seen:
                    continue
                seen.add(keypair)
                near_pairs.append({
                    "a": {"image_id": entries[a]["image_id"], "filename": entries[a]["filename"]},
                    "b": {"image_id": entries[b]["image_id"], "filename": entries[b]["filename"]},
                    "distance": dist,
                })
        for b in range(4):
            key = (b, (h >> (b * 16)) & 0xFFFF)
            buckets.setdefault(key, []).append(idx)

    return {
        "empty": False,
        "image_count": len(imgs),
        "processed": len(entries),
        "skipped": skipped,
        "distance_threshold": distance,
        "exact_groups": exact_groups,
        "near_pairs": near_pairs,
    }


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=9090)
    parser.add_argument("--host", type=str, default="0.0.0.0")
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port)