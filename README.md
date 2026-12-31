# Morning Daily Brief · 晨間深度簡報

線上網站：**https://brief.michaellue-tw.workers.dev/**

每日台北時間 **07:00** 自動整理台灣與國際重大政經新聞、金融市場脈動、社群熱門話題、AI 科技前沿動態、精選深度長文與重點議題深度解析，並透過 GitHub + Cloudflare 自動發布的互動式晨報網站。

## 專案結構

```text
morning-daily-brief/
├── index.html               # 互動式晨報靜態主頁（免編譯、直接部署至 Cloudflare Pages）
├── styles.css               # 報刊編輯風格響應式樣式（支援深淺色與字級切換）
├── app.js                   # 期數切換、關鍵字篩選、已讀標記、重點解析分頁與一鍵匯入 JSON
├── .github/workflows/
│   └── daily-brief.yml      # 每日 07:00（台北時間）自動執行生成、驗證並推送至 main
├── scripts/
│   ├── add_edition.py       # 驗證每日 JSON、寫入 data/YYYY-MM-DD.json 並更新 manifest.json
│   └── generate_brief.py    # 呼叫 Gemini API（Google Search Grounding）產出每日簡報 JSON
└── data/
    ├── manifest.json        # 所有已發布期數索引（由腳本自動維護）
    └── YYYY-MM-DD.json      # 各期晨報資料
```

## 全自動排程發布（GitHub Actions + Gemini API）

儲存庫內建 [`.github/workflows/daily-brief.yml`](.github/workflows/daily-brief.yml)，每天台北時間 **07:00**（`0 23 * * *` UTC）自動執行：

1. 前往 [Google AI Studio](https://aistudio.google.com/apikey) 取得一組 **Gemini API Key**。
2. 至 GitHub 儲存庫 **Settings → Secrets and variables → Actions → Repository secrets**，新增：
   - Name：`GEMINI_API_KEY`
   - Secret：貼上您的 Gemini API Key
3. （選用）若要切換模型，可在 **Variables** 新增 `GEMINI_MODEL`（預設為 `gemini-3.8-flash`）。
4. 可在 GitHub **Actions → Publish Daily Morning Brief → Run workflow** 手動立即測試（勾選 `force` 可強制覆蓋當日期數）。

## 手動發布新的一期

將產出的 JSON 存成檔案後，在儲存庫根目錄執行：

```bash
python3 scripts/add_edition.py /tmp/today_edition.json
git add data/
git commit -m "chore(edition): publish YYYY-MM-DD morning brief"
git push origin main
```

`scripts/add_edition.py` 僅使用 Python 3 標準函式庫，會自動驗證必要欄位與網址格式、寫入 `data/YYYY-MM-DD.json`，並依日期倒序更新 `data/manifest.json`。

## Cloudflare Pages / Workers 部署設定

- **Framework preset**: None（純靜態網站）
- **Build command**: 留空
- **Build output directory**: `/`（或 `.`）
- **Production branch**: `main`

每次推送新的期數到 `main` 分支，Cloudflare 會自動偵測並於數十秒內完成上線。
