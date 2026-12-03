/**
 * シートの読み書き（GAS の API を使う部分）
 */

var SHEET = {
  DAILY: '日報',
  ITEMS: '商品別',
  SETTINGS: '設定',
  TEMPLATE: '週報テンプレート',
  SUMMARY: '週次集計',
  LOG: '送信履歴',
};

/** 設定シートの初期値（項目, 値, 説明） */
var DEFAULT_SETTINGS_ROWS = [
  ['項目', '値', '説明'],
  ['店舗名', 'カフェ こもれび（架空）', '帳票とメールに出る店名'],
  ['宛先', '', '週報を送る相手。複数はカンマ区切り。テストモードでは使わない'],
  ['CC', '', 'CC に入れる相手（空でもよい）'],
  ['件名', DEFAULT_SUBJECT, '{{店舗名}} {{期間}} などが使える'],
  ['本文', DEFAULT_BODY, '{{売上表示}} {{売上前週比}} {{客数}} {{一位の商品}} などが使える'],
  ['送信モード', 'テスト', '「テスト」は自分にだけ送る。「本番」で宛先に送る'],
  ['PDF保存フォルダID', '', 'Google ドライブのフォルダ ID。空ならマイドライブ直下（プレビュー時のみ）'],
  ['ランキング件数', 5, '商品別ランキングに出す件数（1〜20）'],
  ['作成者表記', 'ひまつくり工房', '帳票の右上に出す名前（屋号）'],
];

/**
 * はじめの設定: 設定・テンプレート・送信履歴のシートを作る。
 * すでにあるシートはさわらない（お客さんが直した内容を消さないため）。
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var made = [];

  if (!ss.getSheetByName(SHEET.SETTINGS)) {
    var s = ss.insertSheet(SHEET.SETTINGS);
    s.getRange(1, 1, DEFAULT_SETTINGS_ROWS.length, 3).setValues(DEFAULT_SETTINGS_ROWS);
    s.getRange('A1:C1').setFontWeight('bold').setBackground('#e8eaed');
    s.getRange('B2:B').setWrap(true).setVerticalAlignment('top');
    s.getRange('C2:C').setFontColor('#5f6368');
    s.setColumnWidth(1, 150).setColumnWidth(2, 380).setColumnWidth(3, 420);
    s.setFrozenRows(1);
    s.getRange('B7').setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['テスト', '本番'], true).build()
    );
    made.push(SHEET.SETTINGS);
  }

  if (!ss.getSheetByName(SHEET.TEMPLATE)) {
    buildTemplateSheet_(ss.insertSheet(SHEET.TEMPLATE));
    made.push(SHEET.TEMPLATE);
  }

  if (!ss.getSheetByName(SHEET.LOG)) {
    var log = ss.insertSheet(SHEET.LOG);
    log.getRange(1, 1, 1, 7)
      .setValues([['日時', '対象の週', '種別', '結果', '宛先', 'PDF', 'メッセージ']])
      .setFontWeight('bold')
      .setBackground('#e8eaed');
    log.setFrozenRows(1);
    made.push(SHEET.LOG);
  }

  var missing = [SHEET.DAILY, SHEET.ITEMS].filter(function (n) { return !ss.getSheetByName(n); });
  var msg = made.length ? made.join('・') + ' のシートを作りました。' : '必要なシートはそろっています。';
  if (missing.length) msg += '\n\n' + missing.join('・') + ' のシートがありません。README の手順で CSV を読み込んでください。';
  SpreadsheetApp.getUi().alert('はじめの設定', msg, SpreadsheetApp.getUi().ButtonSet.OK);
}

/**
 * 帳票のテンプレートを作る。お客さんはこのシートの見た目を自由に直してよい。
 * {{名前}} の入ったセルに値が入り、{{日別表}} {{ランキング表}} のセルから下に表が入る。
 */
function buildTemplateSheet_(sh) {
  var rows = [
    ['{{店舗名}}　週次売上レポート', '', '', '', '', ''],
    ['期間: {{期間}}', '', '', '', '作成: {{作成者}}', ''],
    ['', '', '', '', '{{作成日}}', ''],
    ['項目', '今週', '前週', '前週比', '', ''],
    ['売上', '{{売上}}', '{{前週売上}}', '{{売上前週比}}', '', ''],
    ['客数', '{{客数}}', '{{前週客数}}', '{{客数前週比}}', '', ''],
    ['客単価', '{{客単価}}', '{{前週客単価}}', '{{客単価前週比}}', '', ''],
    ['営業日数', '{{営業日数}}', '{{前週営業日数}}', '', '', ''],
    ['', '', '', '', '', ''],
    ['日別の売上', '', '', '', '', ''],
    ['日付', '曜日', '客数', '売上', '客単価', ''],
    ['{{日別表}}', '', '', '', '', ''],
  ];
  // 日別表は7行（12〜18行目）
  for (var i = 0; i < 6; i++) rows.push(['', '', '', '', '', '']);
  rows.push(['', '', '', '', '', '']);
  rows.push(['商品別ランキング（売上の多い順）', '', '', '', '', '']);
  rows.push(['順位', '商品名', '数量', '売上', '構成比', '前週の順位']);
  rows.push(['{{ランキング表}}', '', '', '', '', '']);
  sh.getRange(1, 1, rows.length, 6).setValues(rows);

  sh.getRange('A1:F1').merge().setFontSize(16).setFontWeight('bold');
  sh.getRange('E2:F2').merge().setHorizontalAlignment('right');
  sh.getRange('E3:F3').merge().setHorizontalAlignment('right').setFontColor('#5f6368');
  [sh.getRange('A4:D4'), sh.getRange('A11:E11'), sh.getRange('A21:F21')].forEach(function (r) {
    r.setFontWeight('bold').setBackground('#1a73e8').setFontColor('#ffffff');
  });
  [sh.getRange('A10'), sh.getRange('A20')].forEach(function (r) {
    r.setFontWeight('bold').setFontSize(12);
  });
  sh.getRange('A4:D8').setBorder(true, true, true, true, true, true, '#dadce0', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange('A11:E18').setBorder(true, true, true, true, true, true, '#dadce0', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange('A21:F30').setBorder(true, true, true, true, true, true, '#dadce0', SpreadsheetApp.BorderStyle.SOLID);

  sh.getRange('B5:C5').setNumberFormat('¥#,##0');
  sh.getRange('B6:C6').setNumberFormat('#,##0"人"');
  sh.getRange('B7:C7').setNumberFormat('¥#,##0');
  sh.getRange('C12:C18').setNumberFormat('#,##0');
  sh.getRange('D12:E18').setNumberFormat('¥#,##0');
  sh.getRange('C22:C41').setNumberFormat('#,##0');
  sh.getRange('D22:D41').setNumberFormat('¥#,##0');
  sh.getRange('E22:E41').setNumberFormat('0.0%');
  sh.getRange('B4:F41').setHorizontalAlignment('right');
  sh.getRange('B12:B18').setHorizontalAlignment('center');
  sh.getRange('B22:B41').setHorizontalAlignment('left');
  sh.getRange('A1:F41').setFontFamily('Noto Sans JP');

  sh.setColumnWidth(1, 130);
  sh.setColumnWidth(2, 150);
  [3, 4, 5, 6].forEach(function (c) { sh.setColumnWidth(c, 100); });
  sh.setHiddenGridlines(true);
}

/** 日付の入ったセルを、スプレッドシートのタイムゾーンで 'yyyy-MM-dd' にしてから返す */
function readValues_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) throw new Error('「' + name + '」シートがありません。README の手順で作ってください。');
  var tz = ss.getSpreadsheetTimeZone();
  return sh.getDataRange().getValues().map(function (row) {
    return row.map(function (v) {
      return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v;
    });
  });
}

/** 日報・商品別のシートを読む。読めない行があれば、行番号つきでエラーにする */
function loadData_(ss) {
  var daily = parseDailyValues(readValues_(ss, SHEET.DAILY));
  var items = parseItemValues(readValues_(ss, SHEET.ITEMS));
  var errors = daily.errors.map(function (e) { return SHEET.DAILY + ' ' + e.row + '行目: ' + e.message; })
    .concat(items.errors.map(function (e) { return SHEET.ITEMS + ' ' + e.row + '行目: ' + e.message; }));
  if (errors.length) {
    throw new Error('読めない行があります。直してからもう一度動かしてください。\n' + errors.slice(0, 10).join('\n'));
  }
  return { daily: daily.records, items: items.records };
}

function loadSettings_(ss) {
  var sh = ss.getSheetByName(SHEET.SETTINGS);
  if (!sh) throw new Error('「設定」シートがありません。メニューの「はじめの設定」を動かしてください。');
  return resolveSettings(parseSettings(sh.getDataRange().getValues()));
}

function writeSummarySheet_(ss, data) {
  var table = buildSummaryTable(aggregateAllWeeks(data.daily, data.items));
  var sh = ss.getSheetByName(SHEET.SUMMARY) || ss.insertSheet(SHEET.SUMMARY);
  sh.clear();
  sh.getRange(1, 1, table.length, table[0].length).setValues(table);
  sh.getRange(1, 1, 1, table[0].length).setFontWeight('bold').setBackground('#e8eaed');
  if (table.length > 1) {
    sh.getRange(2, 4, table.length - 1, 1).setNumberFormat('¥#,##0');
    sh.getRange(2, 6, table.length - 1, 1).setNumberFormat('#,##0');
    sh.getRange(2, 8, table.length - 1, 1).setNumberFormat('¥#,##0');
  }
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, table[0].length);
}

function appendLog_(ss, entry) {
  var sh = ss.getSheetByName(SHEET.LOG);
  if (!sh) return;
  sh.appendRow([
    new Date(),
    entry.weekStart ? formatWeekLabel(entry.weekStart) : '',
    entry.kind || '',
    entry.result || '',
    entry.to || '',
    entry.fileUrl || '',
    entry.message || '',
  ]);
}
