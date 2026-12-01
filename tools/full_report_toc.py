"""Measure where each heading of the full report landed and write report/_full_toc_pages.json.

Headings are located in document order, starting after the CONTENTS page, so repeated
sub-heading letters ("A. Background", "A. Corpus" ...) resolve to the right section.
Printed page number = physical page index + 1 (the cover is page 1, unnumbered).
"""
import json
import re
import sys
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
entries = json.loads((ROOT / "report" / "_full_toc_entries.json").read_text(encoding="utf8"))
pdf = fitz.open(ROOT / "report" / "Team10_Report.pdf")

norm = lambda s: re.sub(r"\s+", " ", s.replace("–", "-").replace("—", "-")).strip()
lines = []  # (page_index, line)
start = None
for i, page in enumerate(pdf):
    for ln in page.get_text().splitlines():
        lines.append((i, norm(ln)))
    if start is None and any(norm(l) == "CONTENTS" for l in page.get_text().splitlines()):
        start = len(lines)
if start is None:
    sys.exit("CONTENTS page not found")

out, pos, missing = {}, start, []
for e in entries:
    target = norm(e["find"].replace("–", "-"))
    for j in range(pos, len(lines)):
        if lines[j][1].startswith(target) or (len(target) > 40 and target.startswith(lines[j][1]) and len(lines[j][1]) > 25):
            out[e["key"]] = lines[j][0] + 1
            pos = j + 1
            break
    else:
        missing.append(e["find"])

(ROOT / "report" / "_full_toc_pages.json").write_text(json.dumps(out, indent=1), encoding="utf8")
print(f"located {len(out)}/{len(entries)} headings; pages={len(pdf)}")
for m in missing:
    print("MISSING:", m)
