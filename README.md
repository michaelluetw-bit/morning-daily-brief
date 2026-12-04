# Morning Daily Brief · 晨間深度簡報

線上網站：**https://brief.michaellue-tw.workers.dev/**

每日台北時間 **07:00** 自動整理台灣與國際重大政經新聞、金融市場脈動、社群熱門話題、AI 科技前沿動態、精選深度長文與重點議題深度解析，並透過 GitHub + Cloudflare 自動發布的互動式晨報網站。

## 專案結構

```text
morning-daily-brief/
├── index.html               # 互動式晨報靜態主頁（免編譯、直接部署至 Cloudflare Pages）
├── styles.css               # 報刊編輯風格響應式樣式（支援深淺色與字級切換）
├── app.js                   # 期數切換、關鍵字篩選、已讀標記、重點解析分頁與一鍵匯入 JSON
├── scripts/
│   └── add_edition.py       # 驗證每日 JSON、寫入 data/YYYY-MM-DD.json 並更新 manifest.json
└── data/
    ├── manifest.json        # 所有已發布期數索引（由腳本自動維護）
    └── YYYY-MM-DD.json      # 各期晨報資料
```

## 發布新的一期

將產出的 JSON 存成檔案後，在儲存庫根目錄執行：

```bash
python3 scripts/add_edition.py /tmp/today_edition.json
git add data/
git commit -m "chore(edition): publish YYYY-MM-DD morning brief"
git push origin main
```

`scripts/add_edition.py` 僅使用 Python 3 標準函式庫，會自動驗證必要欄位與網址格式、寫入 `data/YYYY-MM-DD.json`，並依日期倒序更新 `data/manifest.json`。

## Cloudflare Pages 部署設定

- **Framework preset**: None（純靜態網站）
- **Build command**: 留空
- **Build output directory**: `/`（或 `.`）
- **Production branch**: `main`

每次推送新的期數到 `main` 分支，Cloudflare Pages 會自動偵測並於數十秒內完成上線。
