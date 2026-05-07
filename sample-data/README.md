# Sample data

Files here are reference templates, not real datasets.

## `classes.example.txt`

The 80 COCO class names, one per line. Use this as a starting point when
your detection model was trained on COCO and you want to reuse those
classes verbatim. For custom classes, write your own `classes.txt` with one
name per line in the same order your model emits — line N corresponds to
class index N − 1 in model output.

## Where to put your real files

Real models and class files belong in `data/{project_id}/model/` and are
managed automatically when you upload them through the Dashboard UI. You
should not need to touch them on disk.
