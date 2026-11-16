#!/usr/bin/env python3
"""Volitelný pomocník: projde složky předmětů v images/ a přepíše images.js.

Každá podsložka images/ je jeden předmět (images/MPI/, images/HCM/, images/MPL/ …)
a obsahuje dvojice obrázků nazev.png + nazev_flipped.png.
Použití: python update_images.py
Není potřeba nic instalovat.
"""
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parent
folder = root / "images"
supported = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".svg"}

for stray in sorted(p.name for p in folder.iterdir() if p.is_file() and p.suffix.lower() in supported):
    print(f"Ignoruji images/{stray}: obrázky patří do složky předmětu, např. images/MPI/")

subjects = {}
for subject in sorted((p for p in folder.iterdir() if p.is_dir()), key=lambda p: p.name.casefold()):
    files = [p for p in subject.iterdir() if p.is_file() and p.suffix.lower() in supported]
    names = {p.name.casefold() for p in files}
    complete = []
    for path in sorted(files, key=lambda p: p.name.casefold()):
        if re.search(r"_flipped$", path.stem, flags=re.I):
            continue
        counterpart = f"{path.stem}_flipped{path.suffix}"
        if counterpart.casefold() in names:
            complete.append(path.name)
        else:
            print(f"Přeskakuji {subject.name}/{path.name}: chybí {counterpart}")
    subjects[subject.name] = complete

out = "// Vygenerováno pomocí update_images.py.\nwindow.FLASHCARD_IMAGES = " + json.dumps(subjects, ensure_ascii=False, indent=2) + ";\n"
(root / "images.js").write_text(out, encoding="utf-8")
for name, complete in subjects.items():
    print(f"{name}: počet dvojic {len(complete)}")
print("Zapsáno do images.js")
