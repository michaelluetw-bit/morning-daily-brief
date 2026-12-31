#!/usr/bin/env python3
"""Generate a Morning Daily Brief edition JSON using Gemini API with Google Search grounding.

Usage:
    GEMINI_API_KEY=... python3 scripts/generate_brief.py --output /tmp/today_edition.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from google import genai
from google.genai import types

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
sys.path.insert(0, str(SCRIPT_DIR))

from add_edition import strip_code_fences, validate_edition  # noqa: E402

TAIPEI_TZ = ZoneInfo("Asia/Taipei")
WEEKDAYS_ZH = ("一", "二", "三", "四", "五", "六", "日")
DEFAULT_MODEL = "gemini-3.8-flash"


def resolve_target_date(date_arg: str | None) -> datetime:
    if date_arg:
        parsed = datetime.strptime(date_arg, "%Y-%m-%d")
        return parsed.replace(tzinfo=TAIPEI_TZ)
    return datetime.now(TAIPEI_TZ)


def load_previous_lead_title(target_date_str: str) -> str:
    manifest_path = REPO_ROOT / "data" / "manifest.json"
    if not manifest_path.is_file():
        return ""
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        for item in manifest.get("editions", []):
            if isinstance(item, dict) and item.get("date") != target_date_str:
                title = item.get("leadTitle", "")
                if isinstance(title, str) and title.strip():
                    return f"{item.get('date')}: {title.strip()}"
    except Exception:
        return ""
    return ""


def build_prompt(target_dt: datetime, prev_lead: str) -> str:
    date_str = target_dt.strftime("%Y-%m-%d")
    ymd = target_dt.strftime("%Y%m%d")
    weekday_zh = WEEKDAYS_ZH[target_dt.weekday()]
    short_label = f"{target_dt.strftime('%m/%d')} ({weekday_zh})"
    full_date = f"{target_dt.year} 年 {target_dt.month} 月 {target_dt.day} 日 · 星期{weekday_zh}"

    prev_note = (
        f"\n注意：前一期頭條已經報導過「{prev_lead}」，今日請優先聚焦過去 24 小時的最新進展與新事件，避免重複前一天舊聞。\n"
        if prev_lead
        else ""
    )

    return f"""你是台灣專業晨間財經科技簡報總編輯。請使用 Google Search 搜尋「{date_str}（台北時間）過去 24 小時內」的最新真實新聞與數據，撰寫今日《晨間深度簡報》並輸出嚴格符合下方 Schema 的單一 JSON 物件。

【語言與事實原則】
1. 全文使用台灣繁體中文與台灣慣用語（例如：輝達、台股、日圓、執行長、資安、那斯達克、標普 500、聯準會）。
2. 所有數字、股價、匯率、人名、日期與新聞來源 URL 必須來自你實際搜尋到的結果，絕不編造網址或數據。每則 `sources` 的 `url` 必須是 `https://` 開頭的真實新聞頁面網址。
3. 內容須涵蓋：台灣與國際重大政經新聞、金融市場（台股最新收盤、美股最新收盤、新台幣／日圓、黃金／原油、比特幣）、社群熱門話題（X、微博熱搜、GitHub／開發者社群）、AI 科技重大動態、2 篇精選深度長文，以及 3 則重點議題深度解析（事件背景、官方與企業回應、深層影響）。
4. `body` 與 `deepdive` 欄位可使用 Markdown 粗體（`**...**`）與段落換行（`\\n\\n`）增加可讀性，資訊密度高、具分析深度。
{prev_note}
【必須嚴格遵守的 JSON Schema】
只輸出純 JSON（不要任何前言、結語或註解），所有欄位皆為必填且不可為空字串：
{{
  "date": "{date_str}",
  "shortLabel": "{short_label}",
  "fullDate": "{full_date}",
  "metrics": [
    {{ "label": "台股與匯市重點", "val": "關鍵數字", "note": "詳述台股最新收盤、台積電、三大法人與新台幣", "tone": "red" }},
    {{ "label": "美股與債市重點", "val": "關鍵數字", "note": "詳述道瓊、標普 500、那斯達克、費半與美債殖利率", "tone": "amber" }},
    {{ "label": "外匯與原物料重點", "val": "關鍵數字", "note": "詳述日圓、黃金與國際原油", "tone": "blue" }},
    {{ "label": "加密貨幣與市場焦點", "val": "關鍵數字", "note": "詳述比特幣、以太幣與最新焦點事件", "tone": "teal" }}
  ],
  "leadNews": {{
    "id": "{ymd}-lead",
    "tag": "頭條焦點 · 主題分類",
    "title": "完整精準的頭條標題",
    "body": "兩段以上深入報導（使用 \\n\\n 分段）",
    "stats": [
      {{ "val": "核心數據 1", "label": "數據說明 1" }},
      {{ "val": "核心數據 2", "label": "數據說明 2" }},
      {{ "val": "核心數據 3", "label": "數據說明 3" }}
    ],
    "sources": [
      {{ "name": "來源媒體（文章標題）", "url": "https://..." }}
    ]
  }},
  "sideNews": [
    {{
      "id": "{ymd}-news-2",
      "tag": "台灣政經與財經 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }},
    {{
      "id": "{ymd}-news-3",
      "tag": "國際焦點與產業 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }}
  ],
  "social": [
    {{
      "id": "{ymd}-soc-1",
      "tag": "X 熱門話題 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }},
    {{
      "id": "{ymd}-soc-2",
      "tag": "微博熱搜 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }},
    {{
      "id": "{ymd}-soc-3",
      "tag": "GitHub 與開發者社群 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }}
  ],
  "ai": [
    {{
      "id": "{ymd}-ai-1",
      "tag": "AI 科技動態 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }},
    {{
      "id": "{ymd}-ai-2",
      "tag": "AI 科技動態 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }},
    {{
      "id": "{ymd}-ai-3",
      "tag": "AI 科技動態 · 子分類",
      "title": "...",
      "body": "...",
      "sources": [{{ "name": "...", "url": "https://..." }}]
    }}
  ],
  "longform": [
    {{
      "id": "{ymd}-lf-1",
      "tag": "深度長文分類 1",
      "title": "《原文或譯文標題》",
      "body": "精準長文摘要與核心觀點（兩段）",
      "sources": [{{ "name": "來源媒體（標題）", "url": "https://..." }}]
    }},
    {{
      "id": "{ymd}-lf-2",
      "tag": "深度長文分類 2",
      "title": "《原文或譯文標題》",
      "body": "精準長文摘要與核心觀點（兩段）",
      "sources": [{{ "name": "來源媒體（標題）", "url": "https://..." }}]
    }}
  ],
  "deepdive": [
    {{
      "shortTitle": "議題一短標（12字內）",
      "title": "議題一完整標題",
      "subtitle": "核心提問副標",
      "background": "事件背景（含數據與時間軸）",
      "response": "官方與企業回應",
      "impact": "深層影響（條列 1. 2. 3.）"
    }},
    {{
      "shortTitle": "議題二短標（12字內）",
      "title": "議題二完整標題",
      "subtitle": "核心提問副標",
      "background": "事件背景",
      "response": "官方與企業回應",
      "impact": "深層影響（條列 1. 2. 3.）"
    }},
    {{
      "shortTitle": "議題三短標（12字內）",
      "title": "議題三完整標題",
      "subtitle": "核心提問副標",
      "background": "事件背景",
      "response": "官方與企業回應",
      "impact": "深層影響（條列 1. 2. 3.）"
    }}
  ]
}}
"""


def extract_json_object(raw_text: str) -> dict[str, Any]:
    cleaned = strip_code_fences(raw_text)
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed

    raise ValueError("Model response did not contain a valid JSON object")


def generate_edition(
    client: genai.Client,
    model: str,
    target_dt: datetime,
    max_attempts: int = 3,
) -> dict[str, Any]:
    date_str = target_dt.strftime("%Y-%m-%d")
    prev_lead = load_previous_lead_title(date_str)
    base_prompt = build_prompt(target_dt, prev_lead)

    search_tool = types.Tool(google_search=types.GoogleSearch())
    last_raw = ""
    last_errors: list[str] = []

    for attempt in range(1, max_attempts + 1):
        if attempt == 1:
            prompt = base_prompt
            tools = [search_tool]
        else:
            err_lines = "\n".join(f"- {e}" for e in last_errors)
            prompt = (
                "你剛才輸出的 JSON 未通過結構驗證，請修正以下錯誤並重新輸出完整、合法的純 JSON（不要輸出其他文字）：\n"
                f"{err_lines}\n\n"
                f"先前的輸出內容：\n{last_raw}"
            )
            tools = [search_tool]

        print(f"[generate_brief] Attempt {attempt}/{max_attempts} using model={model} ...", flush=True)
        response = client.models.generate_content(
            model=model,
            contents=prompt,
            config=types.GenerateContentConfig(
                tools=tools,
                temperature=0.4,
            ),
        )

        text = (response.text or "").strip()
        last_raw = text
        if not text:
            last_errors = ["Empty response text from Gemini API"]
            continue

        try:
            edition = extract_json_object(text)
        except Exception as exc:
            last_errors = [f"JSON parse error: {exc}"]
            continue

        # Enforce exact date metadata in case model slightly varied formatting.
        weekday_zh = WEEKDAYS_ZH[target_dt.weekday()]
        edition["date"] = date_str
        edition["shortLabel"] = f"{target_dt.strftime('%m/%d')} ({weekday_zh})"
        edition["fullDate"] = (
            f"{target_dt.year} 年 {target_dt.month} 月 {target_dt.day} 日 · 星期{weekday_zh}"
        )

        errors = validate_edition(edition)
        if not errors:
            return edition

        last_errors = errors
        print(f"[generate_brief] Validation failed on attempt {attempt}: {errors}", file=sys.stderr)

    raise RuntimeError(f"Failed to produce valid edition JSON after {max_attempts} attempts: {last_errors}")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Generate Morning Daily Brief JSON via Gemini API.")
    parser.add_argument("--date", help="Target date in YYYY-MM-DD (Asia/Taipei). Defaults to today.")
    parser.add_argument(
        "--model",
        default=os.environ.get("GEMINI_MODEL") or DEFAULT_MODEL,
        help=f"Gemini model ID (default: {DEFAULT_MODEL} or $GEMINI_MODEL).",
    )
    parser.add_argument(
        "--output",
        default="/tmp/today_edition.json",
        help="Path to write generated JSON (default: /tmp/today_edition.json).",
    )
    args = parser.parse_args(argv[1:])

    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        print("Error: GEMINI_API_KEY environment variable is not set.", file=sys.stderr)
        return 1

    target_dt = resolve_target_date(args.date)
    client = genai.Client(api_key=api_key)
    edition = generate_edition(client, args.model, target_dt)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(edition, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[generate_brief] Wrote validated edition {edition['date']} -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
