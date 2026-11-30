-- =====================================================================
-- FlowTower 專案管理 v2：更多 Demo 專案 + 同仁負荷與 KPI 報表
-- 執行順序：schema → reset_demo → advance_demo → reports → control → security → 本檔
-- 可重複執行（idempotent）
-- 內容：
--   1. projects 加 completed_at（結案日，用來判斷「延遲完成」）
--   2. 維護表 pm_settings：負荷過度集中門檻（頁面上可改）
--   3. seed_pm_demo()：8 位同仁、26 個專案（15 進行中＋11 已結案歷史）、約 200 個任務
--   4. 每日重置後自動重灌（pg_cron 22:02 UTC）＋ reset_demo_public() 也一起重灌
-- =====================================================================

alter table projects add column if not exists completed_at date;

create table if not exists pm_settings (
  key text primary key, label text, value numeric not null check (value >= 0), unit text, sort int, note text,
  updated_by text, updated_at timestamptz default now());
insert into pm_settings(key, label, value, unit, sort, note) values
  ('max_projects', '同時負責進行中專案上限', 3,  '個', 1, '超過就標「過度集中」'),
  ('max_tasks',    '同時未完成任務上限',     12, '個', 2, '超過就標「過度集中」'),
  ('max_share',    '佔全組未完成任務比例上限', 20, '%',  3, '8 人平均約 12.5%'),
  ('grace_days',   '延遲寬限天數',           0,  '天', 4, '完成日晚於到期日超過幾天才算延遲；0 = 晚 1 天就算')
on conflict (key) do update set label = excluded.label, unit = excluded.unit, sort = excluded.sort, note = excluded.note;

alter table pm_settings enable row level security;
drop policy if exists m_read on pm_settings;
drop policy if exists m_update on pm_settings;
create policy m_read on pm_settings for select to anon, authenticated using (true);
create policy m_update on pm_settings for update to anon, authenticated using (true) with check (true);
grant select, update on pm_settings to anon, authenticated;
revoke insert, delete, truncate on pm_settings from anon, authenticated;
create or replace function pm_touch() returns trigger language plpgsql as $fn$
begin new.updated_at := now(); return new; end $fn$;
drop trigger if exists trg_touch on pm_settings;
create trigger trg_touch before update on pm_settings for each row execute function pm_touch();

-- ---------------------------------------------------------------------
-- Demo 資料
-- 同仁延遲傾向（late）：陳冠廷、李佳穎偏常延遲；林雅婷負荷最重
-- ---------------------------------------------------------------------
create or replace function seed_pm_demo() returns text
language plpgsql security definer set search_path = public as $fn$
declare
  pr record; i int; n int; d date; st text; dn timestamptz; who text; lag int;
  pool text[] := array['林雅婷','陳冠廷','黃詩涵','王柏翰','李佳穎','張家豪','吳欣怡','劉子軒'];
  wts  int[]  := array[ 22,      12,      14,      10,      12,      12,      9,       9];
  late numeric[] := array[0.15,  0.45,    0.10,    0.12,    0.35,    0.15,    0.08,    0.20];
  phases text[] := array['需求訪談與現況盤點','資料欄位定義','To-Be 流程設計','系統規格撰寫','開發與設定',
                         '測試與驗收','SOP 與教育訓練','上線推廣','成效追蹤報告','主管簡報與結案'];
  tot int; r int; k int; pid uuid; today date := (now() at time zone 'Asia/Taipei')::date;
begin
  perform setseed(0.4242);
  delete from tasks where true; delete from projects where true;

  for pr in select * from (values
    -- name, owner, start, due, done(null=進行中), status, goal, deliverable, 任務數
    ('缺車根因改善',           '林雅婷', -40,  30, null::int, 'active',  '缺車通報下降 30%',          '缺車統計看板＋併單規則', 8),
    ('司機點擊回報上線',       '陳冠廷', -35,  10, null,      'at_risk', '9 庫房司機回報率 80%',      'LINE 回報介面＋教育訓練', 7),
    ('帳單自動化',             '黃詩涵', -60,  45, null,      'active',  '帳單人工時數減半',          '費率資料庫＋帳單比對工具', 9),
    ('派車模擬平台',           '林雅婷', -20,  60, null,      'active',  '派車推薦採用率 70%',        '推薦引擎＋模擬報告', 8),
    ('運輸異常通報流程',       '王柏翰', -25,  20, null,      'active',  '異常 15 分鐘內通報',        '通報 SOP＋分級表', 6),
    ('回單盤點數位化',         '李佳穎', -30,   5, null,      'at_risk', '紙本車單 7 天繳回率 95%',   '回單盤點工具', 7),
    ('OP Milestone 更新',      '林雅婷', -15,  35, null,      'active',  'Milestone 回傳率 98%',      'Milestone 規則與看板', 6),
    ('運輸帳單稽核',           '黃詩涵', -10,  50, null,      'active',  '帳單差異 < 0.5%',           '稽核規則＋差異報表', 6),
    ('KPI Dashboard 2.0',      '張家豪', -45,  15, null,      'active',  '11 項 KPI 每日自動更新',    'Power BI 報表', 8),
    ('TMS 新客戶上線（曜光）', '陳冠廷', -50,  -5, null,      'at_risk', '如期上線、首月準時率 95%',  '主檔＋EDI＋SOP', 9),
    ('運輸商季度評鑑',         '吳欣怡', -20,  25, null,      'active',  '4 家運輸商完成 Q4 評鑑',    'Scorecard＋QBR 簡報', 5),
    ('跟車稽核排程系統',       '林雅婷',  -5,  70, null,      'active',  '每月稽核執行率 100%',       '稽核排程表＋紀錄表單', 6),
    ('司機教育訓練線上化',     '劉子軒', -30,  40, null,      'active',  '訓練涵蓋率 90%',            '線上課程＋測驗', 7),
    ('併車規則優化',           '張家豪', -12,  28, null,      'active',  '每日省 5 趟',               '併車規則 v2', 5),
    ('紙本車單回收追蹤',       '李佳穎',  -8,  45, null,      'active',  '逾期未繳 < 3%',             '催繳流程＋追蹤表', 5),
    ('運費價卡數位化',         '黃詩涵', -170,-120, -122,     'done',    '價卡 100% 系統化',          '費率資料庫', 7),
    ('車機 GPS 整合',          '張家豪', -160,-100,  -92,     'done',    'GPS 涵蓋 100% 車輛',        'GPS 介接', 8),
    ('夜班調度 SOP',           '王柏翰', -150,-110, -112,     'done',    '夜班交接零遺漏',            '夜班 SOP', 5),
    ('客訴分類標準化',         '吳欣怡', -140, -90,  -85,     'done',    '客訴分類一致率 95%',        '分類標準＋表單', 6),
    ('Pending Trip 自動擷取',  '林雅婷', -130, -70,  -72,     'done',    '人工整理時間歸零',          '自動擷取程式', 7),
    ('運輸商 Scorecard v1',    '陳冠廷', -120, -60,  -46,     'done',    '月度 Scorecard 上線',       'Scorecard 報表', 7),
    ('竹科廠區待時分析',       '劉子軒', -110, -50,  -51,     'done',    '找出前 3 大待時原因',       '待時分析報告', 6),
    ('月結對帳流程改善',       '李佳穎', -100, -40,  -38,     'done',    '月結提早 2 天',             '對帳 SOP', 6),
    ('異常通報 LINE 推播',     '王柏翰',  -90, -30,  -31,     'done',    '通報 5 分鐘內送達',         'LINE 推播', 5),
    ('臨時車詢價流程',         '陳冠廷',  -80, -20,  -12,     'done',    '詢價 30 分鐘內完成',        '詢價 SOP＋比價表', 6),
    ('Master Table 資料品質',  '張家豪',  -70, -25,  -26,     'done',    '資料錯誤率 < 1%',           '資料檢核規則', 6)
  ) v(name, owner, s, e, c, status, goal, dl, nt) loop
    insert into projects(name, owner, dept, goal, expected_deliverable, start_date, due_date, status, completed_at)
    values (pr.name, pr.owner, '運輸部', pr.goal, pr.dl, today + pr.s, today + pr.e, pr.status,
            case when pr.c is null then null else today + pr.c end)
    returning id into pid;

    n := pr.nt;
    for i in 1..n loop
      d := today + pr.s + ceil((pr.e - pr.s) * i::numeric / n)::int;
      -- 負責人：專案負責人約 35%，其餘依權重抽
      if random() < 0.35 then who := pr.owner;
      else
        tot := 0; foreach r in array wts loop tot := tot + r; end loop;
        r := floor(random() * tot)::int; k := 1;
        while r >= wts[k] loop r := r - wts[k]; k := k + 1; end loop;
        who := pool[k];
      end if;
      lag := case when random() < late[array_position(pool, who)] then 1 + floor(random() * 9)::int
                  else -floor(random() * 4)::int end;
      if pr.c is not null then                       -- 已結案專案：全部完成
        st := 'done'; dn := (d + lag) + time '17:00';
        if (d + lag) > today + pr.c then dn := (today + pr.c) + time '12:00'; end if;
      elsif d < today then                           -- 已到期
        if (d + lag) < today and random() < 0.85 then st := 'done'; dn := (d + lag) + time '17:00';
        else st := 'overdue'; dn := null; end if;
      elsif d <= today + 7 then st := case when random() < 0.4 then 'review' else 'doing' end; dn := null;
      elsif d <= today + 20 then st := case when random() < 0.5 then 'doing' else 'todo' end; dn := null;
      else st := 'todo'; dn := null;
      end if;
      insert into tasks(project_id, title, assignee, reviewer, due_date, status, deliverable, source, done_at, created_at)
      values (pid, phases[least(10, ceil(i * 10.0 / n)::int)] || case when n > 8 and i % 2 = 0 then '（二）' else '' end,
              who, case when who = pr.owner then '部門主管' else pr.owner end, d, st,
              phases[least(10, ceil(i * 10.0 / n)::int)] || '產出', case when i % 3 = 0 then '週會' else '專案會議' end,
              dn, (today + pr.s) + time '09:00');
    end loop;
  end loop;

  -- 原本 reset_demo 的「任務審核」核准單會指到被刪掉的任務 → 改指到目前待審任務
  update approvals a set ref_id = t.id, title = t.title || ' → 送審', requested_by = t.assignee
  from (select id, title, assignee from tasks where status = 'review' order by due_date limit 1) t
  where a.kind = 'task_review';

  return 'pm demo: ' || (select count(*) from projects) || ' projects, ' || (select count(*) from tasks) || ' tasks';
end $fn$;
revoke execute on function seed_pm_demo() from public, anon, authenticated;

-- 每日 06:00 重置後（22:00 UTC），22:02 UTC 重灌專案 Demo
create extension if not exists pg_cron;
select cron.unschedule('ft-pm-demo') where exists (select 1 from cron.job where jobname = 'ft-pm-demo');
select cron.schedule('ft-pm-demo', '2 22 * * *', $$select public.seed_pm_demo()$$);

-- 網站上的「重置 Demo」按鈕也一起重灌（內容同 security.sql，多一行 seed_pm_demo）
create or replace function reset_demo_public() returns text
language plpgsql security definer set search_path = public as $fn$
declare last timestamptz; r text;
begin
  select v into last from demo_meta where k = 'last_public_reset' for update;
  if last is not null and last > now() - interval '60 seconds' then
    return 'skipped: 剛剛已重置過，請 1 分鐘後再試';
  end if;
  insert into demo_meta(k, v) values ('last_public_reset', now())
    on conflict (k) do update set v = excluded.v;
  r := reset_demo();
  if to_regprocedure('public.gen_report_history(integer)') is not null then perform gen_report_history(180); end if;
  if to_regprocedure('public.seed_pm_demo()') is not null then perform seed_pm_demo(); end if;
  return r;
end $fn$;
revoke execute on function reset_demo_public() from public;
grant execute on function reset_demo_public() to anon, authenticated;

select seed_pm_demo();
