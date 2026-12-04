# 英文口說練習 APP — 設定教學

手機、電腦都能用的英文語音對話練習。AI 用 Google Gemini，紀錄自動存到 Notion。

整體架構：

```
手機／電腦瀏覽器（GitHub Pages 上的 APP）
   ├─ 語音辨識、朗讀：瀏覽器內建（免費）
   ├─ AI 對話與報告：Google Gemini API（你的金鑰，只存在你的瀏覽器）
   └─ 存紀錄：Cloudflare Worker 中繼站 ──► Notion 兩個資料庫
```

> 程式碼裡沒有任何金鑰。Gemini 金鑰存在各裝置瀏覽器；Notion 金鑰只存在 Cloudflare。

---

## 步驟 1：Gemini API 金鑰

1. 打開 https://aistudio.google.com/apikey ，用 Google 帳號登入。
2. 按「Create API key」，複製金鑰（`AIza` 開頭）。
3. 之後在 APP 的「設定」頁貼上，每台裝置貼一次。

Gemini Flash 有免費額度，個人練習通常夠用。

---

## 步驟 2：Notion 資料庫與 Integration

### 2-1 建立兩個資料庫
欄位名稱要**完全一樣**（中繼站靠名稱寫入）。

**英文練習紀錄**

| 欄位 | 類型 |
|---|---|
| 標題 | 標題（Title） |
| 日期 | 日期 |
| 情境 | 選擇（Select） |
| 分類 | 選擇（Select） |
| 分鐘數 | 數字 |
| 程度 | 選擇（Select） |
| 分數 | 數字 |
| 錯誤數 | 數字 |
| 總字數 | 數字 |
| 不同單字 | 數字 |
| 新單字數 | 數字 |
| 新單字 | 文字 |
| 本機ID | 文字 |

**英文筆記本**

| 欄位 | 類型 |
|---|---|
| 英文 | 標題（Title） |
| 中文 | 文字 |
| 例句 | 文字 |
| 類型 | 選擇（Select） |
| 來源 | 文字 |
| 複習次數 | 數字 |
| 本機ID | 文字 |
| 加入日期 | 日期 |

（也可以請 Claude 用 Notion 連接器幫你建立這兩個資料庫。）

### 2-2 建立 Integration
1. 打開 https://www.notion.so/profile/integrations → 「新增整合（New integration）」。
2. 類型選 Internal，選你的工作區，建立後複製「Internal Integration Secret」（`ntn_` 開頭）。
3. 回到兩個資料庫頁面，右上角「⋯」→「連線（Connections）」→ 加入剛建立的整合。**兩個資料庫都要加。**

### 2-3 取得資料庫 ID
打開資料庫（整頁檢視），網址長這樣：
`https://www.notion.so/xxxx/` **`1a2b3c4d5e6f...`**（32 碼）`?v=...`
`?v=` 前面那 32 碼就是資料庫 ID。兩個都記下來。

---

## 步驟 3：Cloudflare Worker 中繼站（免費）

Notion 不允許網頁直接寫入，所以需要這個小中繼站。

1. 註冊／登入 https://dash.cloudflare.com 。
2. 左側「Workers & Pages」→「Create」→「Create Worker」（Hello World 範本），名稱例如 `english-notion` → Deploy。
3. 按「Edit code」，把 `worker/notion-proxy.js` 的內容**全部貼上取代**，按「Deploy」。
4. 回到這個 Worker 的「Settings」→「Variables and Secrets」，新增：

| 名稱 | 類型 | 值 |
|---|---|---|
| `NOTION_TOKEN` | Secret | 步驟 2-2 的 Notion 金鑰 |
| `SESSIONS_DB` | Text | 「英文練習紀錄」資料庫 ID |
| `NOTES_DB` | Text | 「英文筆記本」資料庫 ID |
| `APP_SECRET` | Secret | 自己想一組長一點的密碼 |
| `GEMINI_KEY` | Secret | 步驟 1 的 Gemini 金鑰（設了之後每台裝置只要輸入 APP 密碼） |
| `ALLOWED_ORIGIN` | Text（選填） | 你的 APP 網址，例如 `https://你的帳號.github.io` |

5. 記下 Worker 網址，例如 `https://english-notion.你的帳號.workers.dev`。

---

## 步驟 4：把 APP 放上 GitHub Pages（免費）

1. 註冊／登入 https://github.com ，右上「+」→「New repository」，名稱例如 `english-practice`，選 **Public**，建立。
2. 在新 repo 頁面按「uploading an existing file」，把這個資料夾內的檔案全部拖進去（`index.html`、`app.js`… 以及 `worker` 資料夾都可以），按「Commit changes」。
3. repo 的「Settings」→「Pages」→ Source 選「Deploy from a branch」，Branch 選 `main`、資料夾 `/ (root)` → Save。
4. 等 1～2 分鐘，網址會是 `https://你的帳號.github.io/english-practice/`。

之後要更新 APP：在 repo 重新上傳改過的檔案即可。

---

## 步驟 5：開始使用

1. 用手機或電腦打開 APP 網址。
2. 練習頁上方輸入 **APP 密碼**（`APP_SECRET`）→ 登入。每台裝置只要一次，可讓瀏覽器／iPhone 鑰匙圈記住密碼。
   - 中繼站網址已寫在程式裡；Gemini 金鑰放在 Cloudflare 的 `GEMINI_KEY`，裝置上不用填。
   - 想調整聲音、語速，到「設定」頁。
3. 第一次會請你做「程度評估」，聊 5 輪左右後按「結束並看報告」。
4. **加到手機主畫面**
   - iPhone（Safari）：分享按鈕 →「加入主畫面」
   - Android（Chrome）：右上「⋮」→「加到主畫面」／「安裝應用程式」
5. 第一次按麥克風時，瀏覽器會詢問麥克風權限，請允許。

---

## 使用小技巧

- **按一次麥克風開始說，說完停 2.5 秒自動送出**；也可再按一次提早結束。
- 想不到英文怎麼說 → 按「中文求助」再用中文說，AI 會教你說法。
- 對話中出現的 ✏️ 黃色標籤是糾正，點開看說明，可加入筆記本。
- 「結束並看報告」後，紀錄會自動寫入 Notion（沒網路時會先存在手機，之後自動補送）。
- 筆記本的「開始複習」：看中文想英文，優先出複習次數少的。

## 常見問題

| 狀況 | 處理 |
|---|---|
| 麥克風按了沒反應 | Firefox 不支援語音辨識，請用 Chrome（電腦／Android）或 Safari（iPhone），或用「打字」 |
| Gemini 錯誤 404 / model not found | 到設定把模型改成 AI Studio 上看得到的名稱（例如 `gemini-2.5-flash` 或更新的 Flash 版本） |
| Gemini 錯誤 429 | 免費額度用完，稍等或到 AI Studio 開啟付費 |
| Notion 測試顯示「APP 密碼錯誤」 | 設定頁密碼要和 Worker 的 `APP_SECRET` 一樣 |
| Notion 404 / Could not find database | 資料庫 ID 錯，或資料庫沒有加入 Integration 連線 |
| Notion validation error | 資料庫欄位名稱或類型跟上表不一致 |

## 檔案說明

| 檔案 | 用途 |
|---|---|
| `index.html` / `styles.css` | 畫面 |
| `app.js` | 主程式：對話、報告、紀錄、筆記本、統計、設定 |
| `gemini.js` | 呼叫 Gemini（對話、即時糾正、結束報告） |
| `speech.js` | 語音辨識與朗讀 |
| `db.js` | 本機資料庫（快取＋待同步佇列） |
| `notion.js` | 透過中繼站同步 Notion |
| `scenarios.js` | 內建情境，可自行增修 |
| `worker/notion-proxy.js` | 貼到 Cloudflare Worker 的程式 |
| `manifest.json` / `sw.js` / `icon.svg` | 加到主畫面用 |
