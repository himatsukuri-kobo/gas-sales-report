/**
 * 帳票（PDF）を作ってメールで送る（GAS の API を使う部分）
 */

var OUTPUT_SHEET_NAME = '_週報出力'; // テンプレートを一時的にコピーするシート

/**
 * 週報を1回分作る。
 * @param {string} weekStart 対象の週の月曜日（'yyyy-MM-dd'）
 * @param {{send: boolean, kind: string}} opts send=false なら PDF を保存するだけ
 * @return {{label: string, fileUrl: string, to: string}}
 */
function generateReport_(ss, weekStart, opts) {
  var settings = loadSettings_(ss);
  if (opts.send && settings.errors.length) {
    throw new Error('設定シートを直してください。\n' + settings.errors.join('\n'));
  }
  var data = loadData_(ss);
  var report = buildWeeklyReport(data.daily, data.items, weekStart, { topN: settings.topN });
  if (report.current.openDays === 0) {
    throw new Error(report.label + ' の日報がありません。');
  }

  var vars = buildTemplateVars(report, settings, todayKey_(ss));
  var pdf = createPdf_(ss, report, vars).setName(buildPdfFileName(settings, report));

  // PDF をドライブにも残す（フォルダの指定がなければ、プレビューのときだけマイドライブに保存）
  var fileUrl = '';
  if (settings.folderId) {
    fileUrl = DriveApp.getFolderById(settings.folderId).createFile(pdf).getUrl();
  } else if (!opts.send) {
    fileUrl = DriveApp.createFile(pdf).getUrl();
  }

  var toText = '';
  if (opts.send) {
    var rcpt = buildMailRecipients(settings, Session.getEffectiveUser().getEmail());
    if (rcpt.to.length === 0) throw new Error('送り先がありません。');
    var mail = {
      to: rcpt.to.join(','),
      subject: rcpt.subjectPrefix + renderText(settings.subject, vars),
      body: renderText(settings.body, vars),
      attachments: [pdf],
      name: settings.author,
    };
    if (rcpt.cc.length) mail.cc = rcpt.cc.join(',');
    MailApp.sendEmail(mail);
    toText = mail.to + (mail.cc ? '（CC: ' + mail.cc + '）' : '');
  }

  writeSummarySheet_(ss, data);
  appendLog_(ss, {
    weekStart: weekStart,
    kind: opts.kind,
    result: opts.send ? '送信（' + settings.mode + '）' : 'PDF のみ',
    to: toText,
    fileUrl: fileUrl,
  });
  return { label: report.label, fileUrl: fileUrl, to: toText };
}

/**
 * テンプレートをコピーして値を入れ、そのシートだけを PDF にする。コピーは最後に消す。
 */
function createPdf_(ss, report, vars) {
  var template = ss.getSheetByName(SHEET.TEMPLATE);
  if (!template) throw new Error('「週報テンプレート」シートがありません。メニューの「はじめの設定」を動かしてください。');

  var old = ss.getSheetByName(OUTPUT_SHEET_NAME);
  if (old) ss.deleteSheet(old);
  var sh = template.copyTo(ss).setName(OUTPUT_SHEET_NAME);

  try {
    var values = sh.getDataRange().getValues();
    var filled = fillTemplate(values, vars);
    filled.cells.forEach(function (c) {
      sh.getRange(c.row + 1, c.col + 1).setValue(c.value);
    });
    writeTable_(sh, filled.anchors['日別表'], buildDailyTable(report));
    writeTable_(sh, filled.anchors['ランキング表'], buildRankingTable(report));

    SpreadsheetApp.flush();
    return exportSheetAsPdf_(ss, sh);
  } finally {
    ss.deleteSheet(sh);
  }
}

function writeTable_(sh, anchor, table) {
  if (!anchor || table.length === 0) return;
  sh.getRange(anchor.row + 1, anchor.col + 1, table.length, table[0].length).setValues(table);
}

/** シート1枚を A4 縦・幅に合わせて PDF にする */
function exportSheetAsPdf_(ss, sh) {
  var params = {
    format: 'pdf',
    gid: sh.getSheetId(),
    size: 'A4',
    portrait: 'true',
    fitw: 'true',
    gridlines: 'false',
    printtitle: 'false',
    sheetnames: 'false',
    pagenum: 'UNDEFINED',
    fzr: 'false',
    top_margin: '0.6',
    bottom_margin: '0.6',
    left_margin: '0.6',
    right_margin: '0.6',
    r1: 0,
    c1: 0,
    r2: sh.getLastRow(),
    c2: sh.getLastColumn(),
  };
  var query = Object.keys(params).map(function (k) {
    return k + '=' + encodeURIComponent(params[k]);
  }).join('&');
  var url = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?' + query;
  var res = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('PDF を作れませんでした（HTTP ' + res.getResponseCode() + '）');
  }
  return res.getBlob().setContentType('application/pdf');
}
