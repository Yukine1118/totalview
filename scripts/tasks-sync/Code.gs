/**
 * AI 作戰室:把 Google 試算表「任務」分頁同步到網站首頁(Google Apps Script)。
 * 貼到「AI 任務表」試算表 → 擴充功能 → Apps Script。說明見 repo 的 docs/tasks-sync.md。
 *
 * 這份程式不含試算表 ID 或任何密碼:
 * - 讀「目前這份」試算表(綁定在試算表上的指令碼)。
 * - token 放在「專案設定 → 指令碼屬性」的 TASKS_INGEST_TOKEN(只能寫任務表,寫不了持股)。
 * - 案子順序、AI 名單、你的名字也放指令碼屬性(CASE_ORDER、AGENTS、OWNER),不寫在程式裡。
 *
 * 有變動才送;沒變動時每 20 小時補送一次,讓網站知道同步還活著。
 */

var AIWR_ENDPOINT = 'https://ai-war-room-gamma.vercel.app/api/ingest';
var AIWR_SHEET = '任務';
var AIWR_COLUMNS = {
  id: '編號', to: '給誰', task: '任務', priority: '優先', status: '狀態',
  report: '一句回報', url: '結果連結', updated: '更新日期', cases: '案子', ask: '要你做什麼'
};
var AIWR_LIMITS = { id: 20, to: 40, task: 500, priority: 10, status: 20, report: 1000, url: 500, ask: 300, caseName: 40 };
var AIWR_MAX_ROWS = 800;
var AIWR_HEARTBEAT_HOURS = 20;

/** 純函式:試算表的值(含標題列)→ aiwr/v1 內容。測試會直接呼叫它。 */
function aiwrBuildReport(values, config, nowIso) {
  var header = (values[0] || []).map(function (h) { return String(h).trim(); });
  var idx = {};
  var missing = [];
  Object.keys(AIWR_COLUMNS).forEach(function (k) {
    var i = header.indexOf(AIWR_COLUMNS[k]);
    if (i < 0) missing.push(AIWR_COLUMNS[k]);
    idx[k] = i;
  });
  if (missing.length) throw new Error('任務表找不到欄位:' + missing.join('、'));

  var cut = function (s, n) { s = String(s == null ? '' : s).trim(); return s.length > n ? s.slice(0, n) : s; };
  var date = function (s) {
    var m = /(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(String(s || ''));
    if (!m) return '';
    return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  };

  var items = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var get = function (k) { return row[idx[k]]; };
    var task = cut(get('task'), AIWR_LIMITS.task);
    if (!task) continue;
    var cases = String(get('cases') || '').split(/[、,,]/)
      .map(function (c) { return cut(c, AIWR_LIMITS.caseName); })
      .filter(function (c) { return c; })
      .slice(0, 10);
    items.push({
      id: cut(get('id'), AIWR_LIMITS.id) || ('R' + (r + 1)),
      to: cut(get('to'), AIWR_LIMITS.to),
      task: task,
      priority: cut(get('priority'), AIWR_LIMITS.priority),
      status: cut(get('status'), AIWR_LIMITS.status),
      report: cut(get('report'), AIWR_LIMITS.report),
      url: cut(get('url'), AIWR_LIMITS.url),
      updated: date(get('updated')),
      cases: cases,
      ask: cut(get('ask'), AIWR_LIMITS.ask)
    });
  }
  // 太多列時留最新更新的
  if (items.length > AIWR_MAX_ROWS) {
    items.sort(function (a, b) { return b.updated.localeCompare(a.updated); });
    items = items.slice(0, AIWR_MAX_ROWS);
  }

  var list = function (s) {
    return String(s || '').split(/[、,,]/).map(function (x) { return cut(x, 40); }).filter(function (x) { return x; });
  };
  var tasks = { as_of: nowIso, items: items };
  var order = list(config.CASE_ORDER);
  var agents = list(config.AGENTS);
  if (order.length) tasks.case_order = order.slice(0, 50);
  if (agents.length) tasks.agents = agents.slice(0, 20);
  if (config.OWNER) tasks.owner = cut(config.OWNER, 40);

  return { schema: 'aiwr/v1', bot: '任務表', generated_at: nowIso, tasks: tasks };
}

/** 純函式:檢查結果摘要(只有數字和編號,不含任務內容) */
function aiwrSummarize(report, rawRowCount) {
  var items = report.tasks.items;
  var noCase = items.filter(function (t) { return !t.cases.length; }).map(function (t) { return t.id; });
  var noId = items.filter(function (t) { return /^R\d+$/.test(t.id); }).map(function (t) { return t.id; });
  var noDate = items.filter(function (t) { return !t.updated; }).length;
  var size = JSON.stringify(report).length;
  var lines = [
    '欄位檢查:通過(10 個必要欄位都在)',
    '要送出的任務列數:' + items.length + '(試算表共 ' + rawRowCount + ' 列,任務欄空白的不送)',
    '沒填「案子」的列:' + (noCase.length ? noCase.join('、') : '沒有'),
    '沒填「編號」的列(會用列號代替):' + (noId.length ? noId.join('、') : '沒有'),
    '沒有「更新日期」的列數:' + noDate + '(這些列不會被判斷成很久沒動)',
    '內容大小:' + size + ' 字(上限 500000)' + (size > 500000 ? ' ⚠️ 超過上限,網站會拒收' : ''),
    '案子順序(CASE_ORDER):' + (report.tasks.case_order ? report.tasks.case_order.length + ' 個' : '沒設定'),
    'AI 名單(AGENTS):' + (report.tasks.agents ? report.tasks.agents.length + ' 個' : '沒設定'),
    '你的名字(OWNER):' + (report.tasks.owner ? '已設定' : '沒設定(預設 Yukine)')
  ];
  return lines.join('\n');
}

/** 試跑:讀任務表、檢查、在「執行記錄」印出摘要;不送出任何東西,不需要 token */
function checkTasks() {
  var props = PropertiesService.getScriptProperties();
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AIWR_SHEET);
  if (!sheet) throw new Error('找不到分頁「' + AIWR_SHEET + '」');
  var values = sheet.getDataRange().getDisplayValues();
  var nowIso = Utilities.formatDate(new Date(), 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm:ssXXX");
  var report = aiwrBuildReport(values, props.getProperties(), nowIso);
  console.log(aiwrSummarize(report, Math.max(0, values.length - 1)));
}

/** 排程會呼叫這個 */
function syncTasks() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('TASKS_INGEST_TOKEN');
  if (!token) throw new Error('請在「專案設定 → 指令碼屬性」加入 TASKS_INGEST_TOKEN');

  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AIWR_SHEET);
  if (!sheet) throw new Error('找不到分頁「' + AIWR_SHEET + '」');
  var values = sheet.getDataRange().getDisplayValues();
  var nowIso = Utilities.formatDate(new Date(), 'Asia/Taipei', "yyyy-MM-dd'T'HH:mm:ssXXX");
  var report = aiwrBuildReport(values, props.getProperties(), nowIso);

  // 內容(不含時間)沒變,而且最近送過 → 不送
  var content = JSON.stringify([report.tasks.items, report.tasks.case_order, report.tasks.agents, report.tasks.owner]);
  var hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, content, Utilities.Charset.UTF_8));
  var lastHash = props.getProperty('AIWR_LAST_HASH');
  var lastSent = Number(props.getProperty('AIWR_LAST_SENT') || 0);
  if (hash === lastHash && Date.now() - lastSent < AIWR_HEARTBEAT_HOURS * 3600 * 1000) return;

  var res = UrlFetchApp.fetch(AIWR_ENDPOINT, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(report),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 200) {
    // 只記錯誤摘要,不記任務內容
    throw new Error('同步失敗:HTTP ' + code + ' ' + res.getContentText().slice(0, 300));
  }
  props.setProperties({ AIWR_LAST_HASH: hash, AIWR_LAST_SENT: String(Date.now()) });
}

/** 純函式:用兩個隨機 UUID 組成 64 字的 token(約 244 位元隨機) */
function aiwrNewToken(uuid) {
  return (uuid() + uuid()).replace(/-/g, '');
}

/**
 * 不用終端機產生 token:執行一次,會存進「指令碼屬性」的 TASKS_INGEST_TOKEN,
 * 並在「執行記錄」顯示一次,請複製貼到 Vercel 的 TASKS_INGEST_TOKEN。
 * 已經有 token 時不會覆蓋(要換新的,先到指令碼屬性刪掉舊的再執行)。
 */
function createTasksToken() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('TASKS_INGEST_TOKEN')) {
    throw new Error('已經有 TASKS_INGEST_TOKEN 了。要換新的,先到「專案設定 → 指令碼屬性」刪掉它再執行。');
  }
  var token = aiwrNewToken(function () { return Utilities.getUuid(); });
  props.setProperty('TASKS_INGEST_TOKEN', token);
  console.log('已存進指令碼屬性。請把下面這一行完整複製,貼到 Vercel 的 TASKS_INGEST_TOKEN(不要貼到聊天):');
  console.log(token);
}

/** 第一次設定時手動執行一次:建立「每小時」排程(重複執行也只會有一個) */
function installHourlyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncTasks') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncTasks').timeBased().everyHours(1).create();
}
