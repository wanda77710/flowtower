# 資料庫腳本
| 檔案 | 用途 |
|---|---|
| schema.sql | 資料表、檢視、RLS（預設只能讀） |
| seed.sql | 假資料 |
| reset_demo.sql | `reset_demo()`：以現在時間重產假資料；pg_cron 每天 06:00（台灣）執行 |
| advance_demo.sql | `advance_demo()`：每 1 分鐘把假資料訂單依時間推進（自動運轉）；只動 created_by 以 `OP-` 開頭的單 |
| reports.sql | 管理報表 v2：11 項管理指標 × 5 個角度（運輸商／司機／管理同仁／客戶／站點）× 趨勢。180 天歷史（rpt_ 資料表，唯讀）、教育訓練、跟車稽核、管理同仁↔運輸商對應、目標值表 `rpt_kpi_defs`；函式 `rpt_overview / rpt_kpi / rpt_kpi_detail / rpt_fleet / rpt_staff`；pg_cron 每天 06:05 重產 |
| control.sql | 派車推薦 `recommend_vehicles`、即時管控 `v_live_control` + 通知／升級紀錄 `control_alerts`（每分鐘同步）、維護表 `carrier_allocation`（以運輸商名稱為鍵，重置不會洗掉）／`dispatch_weights`／`control_settings`、訂單重量、燈號與報表定義統一 |
| security.sql | 權限強化：公開訪客可讀、可做 Demo 操作，但不能刪除/清空、主檔唯讀、文字與筆數上限；對外重置按鈕 `reset_demo_public()` 每 60 秒最多一次 |
| projects_v2.sql | 專案管理 v2：`projects.completed_at`（結案日）、門檻維護表 `pm_settings`（負荷過度集中、延遲寬限）、`seed_pm_demo()` 產生 8 位同仁／26 個專案／約 170 個任務（含半年歷史）；pg_cron 每天 06:02 重灌，重置按鈕也會一起重灌 |
| setup_all.sql | schema + seed 一次建立 |

## 執行順序（新建或更新都一樣，可重複執行）
1. `setup_all.sql`（只有第一次建立時需要）
2. `reset_demo.sql`
3. `advance_demo.sql`
4. `reports.sql`
5. `control.sql`
6. `security.sql` ← **每次重跑 1–5 之後都要再跑一次**
7. `projects_v2.sql`（專案管理 Demo 與同仁負荷報表）

庫房代碼為中性代碼：N1–N4（北區）、H1–H2（竹區）、C1（中區）、S1–S2（南區）。
