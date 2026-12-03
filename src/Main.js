/**
 * 入口（メニュー・時間トリガー）
 *
 * - onOpen: スプレッドシートを開くと「週報」メニューが出る
 * - runWeeklyReport: 時間トリガーから呼ばれる。先週（月〜日）の週報を作って送る
 * - installWeeklyTrigger / removeWeeklyTrigger: 毎週月曜の朝のトリガーをつける・外す
 */

var TRIGGER_HANDLER = 'runWeeklyReport';
var TRIGGER_HOUR = 7; // 7時台のどこかで動く（GAS の時間トリガーは1時間の幅がある）

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('週報')
    .addItem('先週の週報を送る', 'menuSendLastWeek')
    .addItem('週を指定して送る…', 'menuSendForWeek')
    .addItem('PDF だけ作る（送らない）', 'menuPreviewPdf')
    .addSeparator()
    .addItem('週次集計シートを更新する', 'menuUpdateSummary')
    .addSeparator()
    .addItem('毎週月曜の自動送信をオンにする', 'installWeeklyTrigger')
    .addItem('自動送信をオフにする', 'removeWeeklyTrigger')
    .addSeparator()
    .addItem('はじめの設定（シートを作る）', 'setupSheets')
    .addToUi();
}

// ---------------------------------------------------------------------------
// 時間トリガー
// ---------------------------------------------------------------------------

/** 時間トリガーから呼ばれる。先週の週報を作って送る */
function runWeeklyReport() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var weekStart = lastCompletedWeekStart(todayKey_(ss));
  try {
    generateReport_(ss, weekStart, { send: true, kind: '自動' });
  } catch (e) {
    appendLog_(ss, { weekStart: weekStart, kind: '自動', result: '失敗', message: String(e && e.message || e) });
    throw e; // 投げ直すと、Google からトリガー失敗のメールが届く
  }
}

/** 毎週月曜の朝に runWeeklyReport を動かすトリガーをつける（2重にならないよう先に外す） */
function installWeeklyTrigger() {
  deleteTriggers_();
  ScriptApp.newTrigger(TRIGGER_HANDLER)
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(TRIGGER_HOUR)
    .everyWeeks(1)
    .create();
  toast_('毎週月曜 ' + TRIGGER_HOUR + '時台に、先週の週報を自動で送ります。');
}

function removeWeeklyTrigger() {
  var n = deleteTriggers_();
  toast_(n > 0 ? '自動送信をオフにしました。' : '自動送信はもともとオフです。');
}

function deleteTriggers_() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === TRIGGER_HANDLER) {
      ScriptApp.deleteTrigger(t);
      n++;
    }
  });
  return n;
}

// ---------------------------------------------------------------------------
// メニュー（手動）
// ---------------------------------------------------------------------------

function menuSendLastWeek() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  sendWithConfirm_(ss, lastCompletedWeekStart(todayKey_(ss)));
}

function menuSendForWeek() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('週を指定して送る', 'その週の中の日付を入れてください（例: 2026/11/23）', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var key = toDateKey(res.getResponseText());
  if (!key) {
    ui.alert('日付が読めませんでした: ' + res.getResponseText());
    return;
  }
  sendWithConfirm_(SpreadsheetApp.getActiveSpreadsheet(), weekStartOf(key));
}

function menuPreviewPdf() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var weekStart = lastCompletedWeekStart(todayKey_(ss));
  var result = generateReport_(ss, weekStart, { send: false, kind: 'プレビュー' });
  var html = HtmlService.createHtmlOutput(
    '<p>' + escapeHtml_(result.label) + ' の週報を作りました（メールは送っていません）。</p>' +
      '<p><a href="' + result.fileUrl + '" target="_blank">PDF を開く</a></p>'
  ).setWidth(360).setHeight(140);
  SpreadsheetApp.getUi().showModalDialog(html, 'PDF を作りました');
}

function menuUpdateSummary() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var data = loadData_(ss);
  writeSummarySheet_(ss, data);
  ss.setActiveSheet(ss.getSheetByName(SHEET.SUMMARY));
  toast_('週次集計シートを更新しました。');
}

/** 送る前に、宛先と週を確かめるダイアログを出す */
function sendWithConfirm_(ss, weekStart) {
  var ui = SpreadsheetApp.getUi();
  var settings = loadSettings_(ss);
  var rcpt = buildMailRecipients(settings, Session.getEffectiveUser().getEmail());
  var msg = formatWeekLabel(weekStart) + ' の週報を送ります。\n\n' +
    '送信モード: ' + settings.mode + '\n' +
    '宛先: ' + (rcpt.to.join(', ') || '（なし）') + '\n' +
    (rcpt.cc.length ? 'CC: ' + rcpt.cc.join(', ') + '\n' : '') +
    (settings.mode === 'テスト' ? '\n※ テストモードなので、自分にだけ送ります。' : '');
  if (ui.alert('週報を送る', msg, ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
  try {
    var result = generateReport_(ss, weekStart, { send: true, kind: '手動' });
    toast_(result.label + ' の週報を送りました。');
  } catch (e) {
    appendLog_(ss, { weekStart: weekStart, kind: '手動', result: '失敗', message: String(e && e.message || e) });
    ui.alert('送れませんでした', String(e && e.message || e), ui.ButtonSet.OK);
  }
}

// ---------------------------------------------------------------------------
// 共通
// ---------------------------------------------------------------------------

/** スプレッドシートのタイムゾーンでの「今日」 */
function todayKey_(ss) {
  return Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd');
}

function toast_(msg) {
  SpreadsheetApp.getActiveSpreadsheet().toast(msg, '週報', 5);
}

function escapeHtml_(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
