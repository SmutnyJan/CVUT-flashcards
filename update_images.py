#!/usr/bin/env python3
"""Volitelný pomocník: projde předměty ve složce Flashcards/ a přepíše images.js.

Každá podsložka Flashcards/ je jeden předmět (Flashcards/MPI/, Flashcards/HCM/ …):
  images/          dvojice obrázků nazev.png + nazev_flipped.png – zapíšou se do images.js
  flashcards.json  textové kartičky – aplikace si je načítá sama, skript je jen zkontroluje
Použití: python update_images.py
Není potřeba nic instalovat.
"""
from pathlib import Path
import json
import re

root = Path(__file__).resolve().parent
folder = root / "Flashcards"
supported = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".svg"}

if not folder.is_dir():
    raise SystemExit("Chybí složka Flashcards/ s podsložkou pro každý předmět (např. Flashcards/MPI/).")


def is_image(path):
    return path.is_file() and path.suffix.lower() in supported


def check_text_cards(path):
    """Vrátí počet platných textových kartiček a vypíše, co je v souboru špatně."""
    if not path.is_file():
        return 0
    name = path.relative_to(root).as_posix()
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except ValueError as error:
        print(f"Chyba v {name}: {error}")
        return 0
    cards = data.get("flashcards") if isinstance(data, dict) else None
    if not isinstance(cards, list):
        print(f'Chyba v {name}: chybí seznam "flashcards"')
        return 0
    valid = [card for card in cards if isinstance(card, dict)
             and all(isinstance(card.get(key), str) and card[key].strip() for key in ("question", "answer"))]
    if len(valid) < len(cards):
        print(f"Pozor v {name}: {len(cards) - len(valid)}× chybí otázka nebo odpověď")
    return len(valid)


for stray in sorted(p.name for p in folder.iterdir() if is_image(p)):
    print(f"Ignoruji Flashcards/{stray}: obrázky patří do složky předmětu, např. Flashcards/MPI/images/")

subjects = {}
texts = {}
for subject in sorted((p for p in folder.iterdir() if p.is_dir()), key=lambda p: p.name.casefold()):
    for stray in sorted(p.name for p in subject.iterdir() if is_image(p)):
        print(f"Ignoruji Flashcards/{subject.name}/{stray}: obrázky patří do Flashcards/{subject.name}/images/")
    images = subject / "images"
    files = [p for p in images.iterdir() if is_image(p)] if images.is_dir() else []
    names = {p.name.casefold() for p in files}
    complete = []
    for path in sorted(files, key=lambda p: p.name.casefold()):
        if re.search(r"_flipped$", path.stem, flags=re.I):
            continue
        counterpart = f"{path.stem}_flipped{path.suffix}"
        if counterpart.casefold() in names:
            complete.append(path.name)
        else:
            print(f"Přeskakuji {subject.name}/images/{path.name}: chybí {counterpart}")
    subjects[subject.name] = complete
    texts[subject.name] = check_text_cards(subject / "flashcards.json")

out = "// Vygenerováno pomocí update_images.py.\nwindow.FLASHCARD_IMAGES = " + json.dumps(subjects, ensure_ascii=False, indent=2) + ";\n"
(root / "images.js").write_text(out, encoding="utf-8")
for name, complete in subjects.items():
    print(f"{name}: obrázkových dvojic {len(complete)}, textových kartiček {texts[name]}")
print("Zapsáno do images.js")
