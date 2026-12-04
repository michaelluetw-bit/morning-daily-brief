#!/usr/bin/env python3
"""Validate a Morning Daily Brief edition JSON, write data/YYYY-MM-DD.json,
and update data/manifest.json.

Usage:
    python3 scripts/add_edition.py /path/to/edition.json
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VALID_TONES = {"red", "amber", "blue", "teal"}
REQUIRED_TOP_KEYS = (
    "date",
    "shortLabel",
    "fullDate",
    "metrics",
    "leadNews",
    "sideNews",
    "social",
    "ai",
    "longform",
    "deepdive",
)


def strip_code_fences(raw: str) -> str:
    text = raw.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


def require_non_empty_str(obj: dict[str, Any], key: str, ctx: str, errors: list[str]) -> str:
    val = obj.get(key)
    if not isinstance(val, str) or not val.strip():
        errors.append(f"{ctx}.{key} must be a non-empty string")
        return ""
    return val.strip()


def validate_sources(sources: Any, ctx: str, errors: list[str]) -> None:
    if not isinstance(sources, list) or not sources:
        errors.append(f"{ctx}.sources must be a non-empty list")
        return
    for i, src in enumerate(sources):
        s_ctx = f"{ctx}.sources[{i}]"
        if not isinstance(src, dict):
            errors.append(f"{s_ctx} must be an object")
            continue
        require_non_empty_str(src, "name", s_ctx, errors)
        url = require_non_empty_str(src, "url", s_ctx, errors)
        if url and not (url.startswith("https://") or url.startswith("http://")):
            errors.append(f"{s_ctx}.url must start with http:// or https:// (got {url!r})")


def validate_news_item(item: Any, ctx: str, errors: list[str], require_stats: bool = False) -> None:
    if not isinstance(item, dict):
        errors.append(f"{ctx} must be an object")
        return
    for field in ("id", "tag", "title", "body"):
        require_non_empty_str(item, field, ctx, errors)
    validate_sources(item.get("sources"), ctx, errors)
    if require_stats:
        stats = item.get("stats")
        if not isinstance(stats, list) or not stats:
            errors.append(f"{ctx}.stats must be a non-empty list")
        else:
            for i, st in enumerate(stats):
                st_ctx = f"{ctx}.stats[{i}]"
                if not isinstance(st, dict):
                    errors.append(f"{st_ctx} must be an object")
                    continue
                require_non_empty_str(st, "val", st_ctx, errors)
                require_non_empty_str(st, "label", st_ctx, errors)


def validate_edition(data: Any) -> list[str]:
    errors: list[str] = []
    if not isinstance(data, dict):
        return ["Root JSON value must be an object"]

    for key in REQUIRED_TOP_KEYS:
        if key not in data:
            errors.append(f"Missing required top-level key: {key}")

    date_str = require_non_empty_str(data, "date", "root", errors)
    if date_str and not DATE_RE.match(date_str):
        errors.append(f"root.date must match YYYY-MM-DD (got {date_str!r})")
    require_non_empty_str(data, "shortLabel", "root", errors)
    require_non_empty_str(data, "fullDate", "root", errors)

    metrics = data.get("metrics")
    if not isinstance(metrics, list) or not metrics:
        errors.append("root.metrics must be a non-empty list")
    else:
        for i, m in enumerate(metrics):
            m_ctx = f"metrics[{i}]"
            if not isinstance(m, dict):
                errors.append(f"{m_ctx} must be an object")
                continue
            for field in ("label", "val", "note", "tone"):
                require_non_empty_str(m, field, m_ctx, errors)
            tone = m.get("tone")
            if isinstance(tone, str) and tone not in VALID_TONES:
                errors.append(f"{m_ctx}.tone must be one of {sorted(VALID_TONES)} (got {tone!r})")

    validate_news_item(data.get("leadNews"), "leadNews", errors, require_stats=True)

    for section in ("sideNews", "social", "ai", "longform"):
        items = data.get(section)
        if not isinstance(items, list) or not items:
            errors.append(f"root.{section} must be a non-empty list")
            continue
        for i, item in enumerate(items):
            validate_news_item(item, f"{section}[{i}]", errors)

    deepdive = data.get("deepdive")
    if not isinstance(deepdive, list) or not deepdive:
        errors.append("root.deepdive must be a non-empty list")
    else:
        for i, dd in enumerate(deepdive):
            d_ctx = f"deepdive[{i}]"
            if not isinstance(dd, dict):
                errors.append(f"{d_ctx} must be an object")
                continue
            for field in ("shortTitle", "title", "subtitle", "background", "response", "impact"):
                require_non_empty_str(dd, field, d_ctx, errors)

    return errors


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("Usage: python3 scripts/add_edition.py <edition.json>", file=sys.stderr)
        return 2

    input_path = Path(argv[1])
    if not input_path.is_file():
        print(f"Error: input file not found: {input_path}", file=sys.stderr)
        return 1

    try:
        raw_text = strip_code_fences(input_path.read_text(encoding="utf-8"))
        edition = json.loads(raw_text)
    except Exception as exc:
        print(f"Error: failed to parse JSON from {input_path}: {exc}", file=sys.stderr)
        return 1

    errors = validate_edition(edition)
    if errors:
        print("Validation failed:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    repo_root = Path(__file__).resolve().parent.parent
    data_dir = repo_root / "data"
    data_dir.mkdir(parents=True, exist_ok=True)

    date_str: str = edition["date"]
    edition_path = data_dir / f"{date_str}.json"
    edition_path.write_text(
        json.dumps(edition, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    manifest_path = data_dir / "manifest.json"
    manifest: dict[str, Any] = {"editions": []}
    if manifest_path.is_file():
        try:
            loaded = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("editions"), list):
                manifest = loaded
            elif isinstance(loaded, list):
                manifest = {"editions": loaded}
        except Exception as exc:
            print(f"Warning: resetting corrupted manifest.json ({exc})", file=sys.stderr)

    entry = {
        "date": date_str,
        "shortLabel": edition["shortLabel"],
        "fullDate": edition["fullDate"],
        "leadTitle": edition["leadNews"]["title"],
        "file": f"data/{date_str}.json",
    }

    by_date: dict[str, dict[str, Any]] = {}
    for item in manifest.get("editions", []):
        if isinstance(item, dict) and isinstance(item.get("date"), str):
            by_date[item["date"]] = item
    by_date[date_str] = entry

    sorted_editions = sorted(by_date.values(), key=lambda x: x["date"], reverse=True)
    updated_manifest = {
        "latest": sorted_editions[0]["date"],
        "count": len(sorted_editions),
        "editions": sorted_editions,
    }
    manifest_path.write_text(
        json.dumps(updated_manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    print(f"Published edition {date_str} -> {edition_path.relative_to(repo_root)}")
    print(f"Updated manifest -> {manifest_path.relative_to(repo_root)} ({len(sorted_editions)} edition(s))")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
