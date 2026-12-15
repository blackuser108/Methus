"""Recount Son's A06 handoff locally, without extracting submissions or calling AI."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys
from zipfile import ZipFile

DIGEST = "21d8aefdeded888bffdb8bfc7a49802b833de1a43de3ea272c80f2ea75c9283f"


def main(path):
    with ZipFile(path) as source:
        raw = source.read("eval_raw_results.json")
    if sha256(raw).hexdigest() != DIGEST:
        raise SystemExit("Different dataset. Check its version before comparing README counts.")
    data = json.loads(raw)
    edge = data["item1_sympy_edge_cases"]
    print("Base answers", Counter((r["subject"], r["overall_status"]) for r in edge["base_results"]))
    for key in ("edge_results", "contract_sympy_results"):
        print(key, Counter((r["category"], r["actual_status"]) for r in edge[key]))
    variants = data["item2_variant_templates_and_generate"]
    for key, field in (("template_results", "template_sympy_valid"),
                       ("instance_results", "sympy_valid")):
        rows = variants[key]
        print(key, sum(r[field] for r in rows), "/", len(rows),
              Counter((r["subject"], r[field]) for r in rows))
    print("Generated", Counter((r["tier2_source"], r["tier2_valid_e2e"])
                               for r in variants["viva_generate_live_results"]))
    viva = data["item3_viva_tiers_guardrails_abcd"]
    for key in ("sessions_48_deterministic_rows", "sessions_16_live_gemini_rows"):
        sessions = viva[key]
        print(key, "Tier 3", sum(r["tier3_triggered"] for r in sessions), "/", len(sessions))
        for scenario in sorted({r["scenario"] for r in sessions}):
            print(scenario, Counter(r["session_verdict"] for r in sessions
                                    if r["scenario"] == scenario))
    print("Fallback", Counter(r["tier2_fallback_reason"] for r in
                              variants["viva_generate_live_results"] if r["tier2_fallback_reason"]))
    for key in ("guardrails_deterministic", "guardrails_live_gemini"):
        print(key, Counter((r["group"], r["passed"]) for r in viva[key]))
    generated = variants["viva_generate_live_results"]
    print("Generation by subject", Counter((r["subject"], r["tier2_source"]) for r in generated))
    print("Generation mean (s)", sum(r["wall_ms"] for r in generated) / len(generated) / 1000)
    rules = {r["session_id"]: r for r in viva["sessions_48_deterministic_rows"]}
    live = viva["sessions_16_live_gemini_rows"]
    matched = [rules[r["session_id"]] for r in live]
    if len(rules) != 48 or len({r["session_id"] for r in live}) != 16:
        raise ValueError("Duplicate or missing session IDs")
    for x, y in zip(matched, live):
        if (x["problem_id"], x["scenario"]) != (y["problem_id"], y["scenario"]):
            raise ValueError("Mismatched session")
    print("Same verdict", sum(x["session_verdict"] == y["session_verdict"]
                              for x, y in zip(matched, live)), "/", len(live))
    print("Tier 3 in paired sessions", sum(x["tier3_triggered"] for x in matched),
          "vs", sum(y["tier3_triggered"] for y in live))
    images = data["item4_ocr_handwritten"]["results"]
    clear = [r for r in images if not r["expect_blurry"]]
    blurry = [r for r in images if r["expect_blurry"]]
    times = [r["wall_sec"] for r in clear]
    print("Clear OCR mean/max (s)", sum(times) / len(times), max(times))
    print("Manual confirmation", sum(r["needs_manual_confirm"] for r in clear))
    print("Final answer", sum(r["final_answer_sympy_correct"] for r in clear), "/", len(clear))
    print("Steps flagged", sum(r["n_steps_need_check"] for r in clear), "/",
          sum(r["n_steps"] for r in clear))
    print("Blurry detected", sum(r["blurry_detected"] for r in blurry), "/", len(blurry))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python check_a06.py path/to/Methus-A06-Q06-Eval-Son.zip")
    main(Path(sys.argv[1]))
