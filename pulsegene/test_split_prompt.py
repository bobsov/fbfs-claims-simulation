"""Run the FBFS splitting instruction against Vertex exactly like ScribeGene /api/split_pdf does.

Usage (from svg-fbfs-claims-simulation):
  GOOGLE_APPLICATION_CREDENTIALS=../svg-scribegene/creds/service-account.json \
    ../svg-scribegene/venv/bin/python pulsegene/test_split_prompt.py [SCAN-...pdf ...]
Writes pulsegene/out/<scan>.split.json for the rules check (node pulsegene/check-split-results.js).
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List

import vertexai
from vertexai.generative_models import GenerativeModel, Part

ROOT = Path(__file__).resolve().parent
DOCS = ROOT.parent / "sample-documents"
OUT = ROOT / "out"
MODEL = os.environ.get("GEMINI_MODEL", "gemini-4-argon")


def analyze(pdf: Path, instruction: str) -> Dict[str, Any]:
    response = GenerativeModel(MODEL).generate_content(
        [instruction, Part.from_data(data=pdf.read_bytes(), mime_type="application/pdf")],
        generation_config={"max_output_tokens": 65536, "temperature": 0.1, "top_p": 0.95},
    )
    text = response.text.strip()
    match = re.search(r"\{.*\}", text, re.S)
    return json.loads(match.group(0) if match else text)


def main(args: List[str]) -> None:
    creds = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", str(ROOT.parent.parent / "svg-scribegene/creds/service-account.json"))
    os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = creds
    project = json.loads(Path(creds).read_text())["project_id"]
    vertexai.init(project=project, location=os.environ.get("VERTEX_AI_LOCATION", "global"))
    instruction = (ROOT / "splitting-instruction.md").read_text()
    OUT.mkdir(exist_ok=True)
    files = [DOCS / a for a in args] if args else sorted(DOCS.glob("SCAN-*.pdf"))
    for pdf in files:
        started = time.time()
        result = analyze(pdf, instruction)
        (OUT / f"{pdf.stem}.split.json").write_text(json.dumps(result, indent=2))
        print(f"\n== {pdf.name} ({time.time() - started:.1f}s)")
        for item in result.get("split_plan", []):
            print(
                f"  p{item.get('start_page')}-{item.get('end_page')} {item.get('doc_type'):<32} "
                f"claim={item.get('claim_number')} subject={item.get('subject_first_name')} {item.get('subject_last_name')} "
                f"conf={item.get('confidence')}"
            )


if __name__ == "__main__":
    main(sys.argv[1:])
