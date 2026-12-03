'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../src/Aggregate.js');

// ---------------------------------------------------------------------------
// テスト用のデータ
// ---------------------------------------------------------------------------

// 2026-11-16(月)〜22(日) を前週、2026-11-23(月)〜29(日) を今週とする
const daily = [
  { date: '2026-11-16', customers: 40, sales: 40000 },
  { date: '2026-11-17', customers: 60, sales: 60000 },
  { date: '2026-11-23', customers: 50, sales: 60000 },
  { date: '2026-11-24', customers: 30, sales: 24000 },
  { date: '2026-11-29', customers: 20, sales: 16000 },
];
const items = [
  { date: '2026-11-16', item: 'コーヒー', quantity: 50, amount: 25000 },
  { date: '2026-11-17', item: 'ケーキ', quantity: 100, amount: 50000 },
  { date: '2026-11-17', item: 'ランチ', quantity: 25, amount: 25000 },
  { date: '2026-11-23', item: 'コーヒー', quantity: 60, amount: 30000 },
  { date: '2026-11-24', item: 'ケーキ', quantity: 40, amount: 20000 },
  { date: '2026-11-29', item: 'ランチ', quantity: 20, amount: 20000 },
  { date: '2026-11-29', item: 'クッキー', quantity: 10, amount: 2500 },
  { date: '2026-11-30', item: 'コーヒー', quantity: 99, amount: 99999 }, // 翌週なので入らない
];

// ---------------------------------------------------------------------------
// 日付
// ---------------------------------------------------------------------------

test('toDateKey: いろいろな書き方の日付をそろえる', () => {
  assert.equal(A.toDateKey('2026-11-23'), '2026-11-23');
  assert.equal(A.toDateKey('2026/1/5'), '2026-01-05');
  assert.equal(A.toDateKey(' 2026.12.03 '), '2026-12-03');
  assert.equal(A.toDateKey(new Date(2026, 10, 23)), '2026-11-23');
  assert.equal(A.toDateKey('2026/02/30'), null); // 存在しない日
  assert.equal(A.toDateKey('11/23'), null);
  assert.equal(A.toDateKey(''), null);
  assert.equal(A.toDateKey(12345), null);
});

test('weekStartOf: 月曜はじまりの週の初日を返す', () => {
  assert.equal(A.weekStartOf('2026-11-23'), '2026-11-23'); // 月
  assert.equal(A.weekStartOf('2026-11-25'), '2026-11-23'); // 水
  assert.equal(A.weekStartOf('2026-11-29'), '2026-11-23'); // 日
  assert.equal(A.weekStartOf('2027-01-01'), '2026-12-28'); // 年をまたぐ
});

test('lastCompletedWeekStart: 月曜の朝に動かすと先週の月曜になる', () => {
  assert.equal(A.lastCompletedWeekStart('2026-11-30'), '2026-11-23'); // 月
  assert.equal(A.lastCompletedWeekStart('2026-12-06'), '2026-11-23'); // 日（まだ今週は終わっていない）
});

test('formatWeekLabel: 週の表示', () => {
  assert.equal(A.formatWeekLabel('2026-11-23'), '2026/11/23（月） 〜 11/29（日）');
  assert.equal(A.formatWeekLabel('2026-12-28'), '2026/12/28（月） 〜 1/3（日）');
});

// ---------------------------------------------------------------------------
// 数値・表示
// ---------------------------------------------------------------------------

test('toNumber: 円記号・カンマ・全角の円記号を読める', () => {
  assert.equal(A.toNumber(1200), 1200);
  assert.equal(A.toNumber('¥1,200'), 1200);
  assert.equal(A.toNumber('￥12,000円'), 12000);
  assert.equal(A.toNumber(' 35 '), 35);
  assert.equal(A.toNumber(''), null);
  assert.equal(A.toNumber('三十'), null);
  assert.equal(A.toNumber(NaN), null);
});

test('formatYen / formatChange', () => {
  assert.equal(A.formatYen(1234567), '¥1,234,567');
  assert.equal(A.formatYen(0), '¥0');
  assert.equal(A.formatYen(-500), '-¥500');
  assert.equal(A.formatChange(0.1234), '+12.3%');
  assert.equal(A.formatChange(-0.05), '-5.0%');
  assert.equal(A.formatChange(0), '±0.0%');
  assert.equal(A.formatChange(null), '—');
  assert.equal(A.formatChange(Infinity), '—');
});

// ---------------------------------------------------------------------------
// シートの値 → レコード
// ---------------------------------------------------------------------------

test('parseDailyValues: 見出しの位置が違っても読める。空行は飛ばす', () => {
  const values = [
    ['メモ', '売上', '日付', '客数'],
    ['', '¥40,000', '2026/11/23', 40],
    ['', '', '', ''],
    ['雨', 30000, '2026-11-24', '30'],
  ];
  const { records, errors } = A.parseDailyValues(values);
  assert.deepEqual(errors, []);
  assert.deepEqual(records, [
    { date: '2026-11-23', customers: 40, sales: 40000 },
    { date: '2026-11-24', customers: 30, sales: 30000 },
  ]);
});

test('parseDailyValues: 読めない行は行番号つきでエラーにする', () => {
  const values = [
    ['日付', '客数', '売上'],
    ['2026/11/23', 40, 40000],
    ['あした', 'たくさん', 1000],
  ];
  const { records, errors } = A.parseDailyValues(values);
  assert.equal(records.length, 1);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].row, 3);
  assert.match(errors[0].message, /日付が読めません/);
  assert.match(errors[0].message, /客数が数値ではありません/);
});

test('parseItemValues: 見出しがないと分かりやすいエラーを出す', () => {
  assert.throws(() => A.parseItemValues([['日付', '商品', '数量', '金額']]), /見出し「商品名」の列が見つかりません/);
});

// ---------------------------------------------------------------------------
// 集計
// ---------------------------------------------------------------------------

test('rankItems: 売上の多い順。同じ売上は同じ順位。構成比も出す', () => {
  const list = A.rankItems([
    { item: 'A', quantity: 1, amount: 100 },
    { item: 'B', quantity: 2, amount: 300 },
    { item: 'C', quantity: 5, amount: 100 },
    { item: 'A', quantity: 1, amount: 100 },
    { item: 'D', quantity: 1, amount: 50 },
  ]);
  assert.deepEqual(list.map((x) => [x.rank, x.item, x.quantity, x.amount]), [
    [1, 'B', 2, 300],
    [2, 'A', 2, 200],
    [3, 'C', 5, 100],
    [4, 'D', 1, 50],
  ]);
  assert.equal(list[0].share, 300 / 650);
  assert.equal(A.rankItems([{ item: 'X', quantity: 1, amount: 10 }, { item: 'Y', quantity: 1, amount: 10 }])[1].rank, 1);
  assert.equal(A.rankItems([], 3).length, 0);
});

test('summarizeWeek: 週の売上・客数・客単価と、休みの日', () => {
  const w = A.summarizeWeek(daily, items, '2026-11-23');
  assert.equal(w.weekEnd, '2026-11-29');
  assert.equal(w.sales, 100000);
  assert.equal(w.customers, 100);
  assert.equal(w.avgSpend, 1000);
  assert.equal(w.openDays, 3);
  assert.equal(w.days.length, 7);
  assert.deepEqual(w.days[2], { date: '2026-11-25', weekday: '水', open: false, customers: 0, sales: 0, avgSpend: 0 });
  assert.equal(w.days[1].avgSpend, 800);
  // 翌週（11/30）の商品は入らない
  assert.equal(w.ranking.find((x) => x.item === 'コーヒー').amount, 30000);
});

test('summarizeWeek: 同じ日が2行あれば足す', () => {
  const w = A.summarizeWeek(
    [
      { date: '2026-11-23', customers: 10, sales: 10000 },
      { date: '2026-11-23', customers: 5, sales: 2000 },
    ],
    [],
    '2026-11-23',
  );
  assert.equal(w.openDays, 1);
  assert.equal(w.days[0].customers, 15);
  assert.equal(w.days[0].sales, 12000);
});

test('buildWeeklyReport: 前週比と前週の順位', () => {
  const r = A.buildWeeklyReport(daily, items, '2026-11-23', { topN: 3 });
  assert.equal(r.hasPrevious, true);
  assert.equal(r.previous.sales, 100000);
  assert.equal(r.previous.customers, 100);
  assert.equal(r.change.sales, 0);
  assert.equal(r.change.customers, 0);
  assert.equal(r.change.avgSpend, 0);
  assert.deepEqual(
    r.ranking.map((x) => [x.rank, x.item, x.previousRank]),
    [
      [1, 'コーヒー', 2],
      [2, 'ケーキ', 1],
      [2, 'ランチ', 2],
    ],
  );
});

test('buildWeeklyReport: 前週のデータがなければ前週比は null', () => {
  const r = A.buildWeeklyReport(daily, items, '2026-11-16');
  assert.equal(r.hasPrevious, false);
  assert.deepEqual(r.change, { sales: null, customers: null, avgSpend: null });
  assert.equal(r.ranking[0].previousRank, null);
});

test('buildWeeklyReport: 客数 0 でも 0 で割らない', () => {
  const r = A.buildWeeklyReport([{ date: '2026-11-23', customers: 0, sales: 5000 }], [], '2026-11-23');
  assert.equal(r.current.avgSpend, 0);
  assert.deepEqual(r.ranking, []);
});

test('buildWeeklyReport: 売上が増えた週の前週比', () => {
  const r = A.buildWeeklyReport(
    [
      { date: '2026-11-16', customers: 100, sales: 100000 },
      { date: '2026-11-23', customers: 110, sales: 121000 },
    ],
    [],
    '2026-11-23',
  );
  assert.ok(Math.abs(r.change.sales - 0.21) < 1e-9);
  assert.ok(Math.abs(r.change.customers - 0.1) < 1e-9);
  assert.ok(Math.abs(r.change.avgSpend - 0.1) < 1e-9);
});

test('aggregateAllWeeks: すべての週を古い順に', () => {
  const weeks = A.aggregateAllWeeks(daily, items);
  assert.deepEqual(weeks.map((w) => w.weekStart), ['2026-11-16', '2026-11-23']);
  assert.equal(weeks[0].topItem, 'ケーキ');
  assert.equal(weeks[1].topItem, 'コーヒー');
  const table = A.buildSummaryTable(weeks);
  assert.equal(table.length, 3);
  assert.deepEqual(table[2].slice(0, 5), ['2026/11/23', '2026/11/29', 3, 100000, '±0.0%']);
});

// ---------------------------------------------------------------------------
// 帳票
// ---------------------------------------------------------------------------

const settings = A.resolveSettings({ 店舗名: 'テスト店', 作成者表記: 'ひまつくり工房' });

test('buildTemplateVars / buildDailyTable / buildRankingTable', () => {
  const r = A.buildWeeklyReport(daily, items, '2026-11-23', { topN: 2 });
  const vars = A.buildTemplateVars(r, settings, '2026-11-30');
  assert.equal(vars['店舗名'], 'テスト店');
  assert.equal(vars['期間'], '2026/11/23（月） 〜 11/29（日）');
  assert.equal(vars['作成日'], '2026/11/30（月）');
  assert.equal(vars['売上'], 100000);
  assert.equal(vars['売上表示'], '¥100,000');
  assert.equal(vars['売上前週比'], '±0.0%');
  assert.equal(vars['一位の商品'], 'コーヒー');
  assert.equal(vars['作成者'], 'ひまつくり工房');

  const dailyTable = A.buildDailyTable(r);
  assert.equal(dailyTable.length, 7);
  assert.deepEqual(dailyTable[0], ['11/23（月）', '月', 50, 60000, 1200]);
  assert.deepEqual(dailyTable[2], ['11/25（水）', '水', '定休日', '', '']);

  const rankingTable = A.buildRankingTable(r);
  assert.deepEqual(rankingTable[0], [1, 'コーヒー', 60, 30000, 30000 / 72500, 2]);
});

test('buildTemplateVars: 前週がないときは「—」', () => {
  const r = A.buildWeeklyReport(daily, items, '2026-11-16');
  const vars = A.buildTemplateVars(r, settings, '2026-11-23');
  assert.equal(vars['前週売上'], '—');
  assert.equal(vars['売上前週比'], '—');
});

test('fillTemplate: セル全体なら値のまま、文の中なら文字で置きかえる', () => {
  const values = [
    ['{{店舗名}} 週報', '', 42],
    ['{{売上}}', '期間: {{期間}} / {{ないもの}}', null],
    ['{{日別表}}', '', ''],
    ['', '{{ ランキング表 }}', ''],
  ];
  const vars = { 店舗名: '店', 売上: 1000, 期間: '11/23〜' };
  const res = A.fillTemplate(values, vars);
  assert.deepEqual(res.cells, [
    { row: 0, col: 0, value: '店 週報' },
    { row: 1, col: 0, value: 1000 },
    { row: 1, col: 1, value: '期間: 11/23〜 / ' },
    { row: 2, col: 0, value: '' },
    { row: 3, col: 1, value: '' },
  ]);
  assert.deepEqual(res.anchors, { 日別表: { row: 2, col: 0 }, ランキング表: { row: 3, col: 1 } });
  assert.deepEqual(res.unknown, ['ないもの']);
});

test('renderText: 件名・本文の差し込み。知らない名前は残す', () => {
  assert.equal(A.renderText('【週報】{{店舗名}} {{期間}} {{謎}}', { 店舗名: '店', 期間: '11/23〜' }), '【週報】店 11/23〜 {{謎}}');
});

// ---------------------------------------------------------------------------
// 設定
// ---------------------------------------------------------------------------

test('parseSettings: 見出し行を飛ばし、項目→値にする', () => {
  const raw = A.parseSettings([
    ['項目', '値', '説明'],
    ['店舗名', ' 店 ', '説明'],
    ['', '無視', ''],
    ['ランキング件数', 3, ''],
  ]);
  assert.deepEqual(raw, { 店舗名: '店', ランキング件数: 3 });
});

test('resolveSettings: 既定値を補う', () => {
  const s = A.resolveSettings({});
  assert.equal(s.mode, 'テスト');
  assert.equal(s.topN, 5);
  assert.equal(s.author, 'ひまつくり工房');
  assert.equal(s.subject, A.DEFAULT_SUBJECT);
  assert.deepEqual(s.to, []);
  assert.deepEqual(s.errors, []);
});

test('resolveSettings: 宛先の区切りとエラー', () => {
  const s = A.resolveSettings({ 宛先: 'a@example.com, b@example.com、c@example.com', 送信モード: '本番', ランキング件数: '50' });
  assert.deepEqual(s.to, ['a@example.com', 'b@example.com', 'c@example.com']);
  assert.equal(s.topN, 20);
  assert.deepEqual(s.errors, []);

  const bad = A.resolveSettings({ 宛先: 'not-an-address', 送信モード: 'すぐ' });
  assert.equal(bad.mode, 'テスト');
  assert.equal(bad.errors.length, 2);

  const noTo = A.resolveSettings({ 送信モード: '本番' });
  assert.match(noTo.errors[0], /宛先が空/);
});

test('buildMailRecipients: テストモードは自分にだけ送る', () => {
  const s = A.resolveSettings({ 宛先: 'shop@example.com', CC: 'boss@example.com' });
  assert.deepEqual(A.buildMailRecipients(s, 'me@example.com'), { to: ['me@example.com'], cc: [], subjectPrefix: '[テスト] ' });

  const prod = A.resolveSettings({ 宛先: 'shop@example.com', CC: 'boss@example.com', 送信モード: '本番' });
  assert.deepEqual(A.buildMailRecipients(prod, 'me@example.com'), { to: ['shop@example.com'], cc: ['boss@example.com'], subjectPrefix: '' });
});

test('buildPdfFileName: ファイル名に使えない文字を置きかえる', () => {
  const r = A.buildWeeklyReport(daily, items, '2026-11-23');
  assert.equal(A.buildPdfFileName({ storeName: 'A/B:店' }, r), '週報_A_B_店_2026-11-23.pdf');
});

// ---------------------------------------------------------------------------
// 同梱のサンプルデータ
// ---------------------------------------------------------------------------

function readCsv(name) {
  const text = fs.readFileSync(path.join(__dirname, '..', 'sample-data', name), 'utf8');
  // サンプルデータにはカンマや改行を含む値がないので、単純に分ける
  return text.trim().split('\n').map((line) => line.split(','));
}

test('サンプルデータ: すべての行が読め、13週分ある', () => {
  const d = A.parseDailyValues(readCsv('daily.csv'));
  const it = A.parseItemValues(readCsv('items.csv'));
  assert.deepEqual(d.errors, []);
  assert.deepEqual(it.errors, []);

  const weeks = A.aggregateAllWeeks(d.records, it.records);
  assert.equal(weeks.length, 13);
  assert.equal(weeks[0].weekStart, '2026-08-31');
  assert.equal(weeks[12].weekStart, '2026-11-23');
  weeks.forEach((w) => assert.ok(w.openDays >= 5 && w.openDays <= 6));
});

test('サンプルデータ: 日報の売上と商品別の金額の合計が日ごとに一致する', () => {
  const d = A.parseDailyValues(readCsv('daily.csv')).records;
  const it = A.parseItemValues(readCsv('items.csv')).records;
  const byDate = {};
  it.forEach((r) => { byDate[r.date] = (byDate[r.date] || 0) + r.amount; });
  d.forEach((r) => assert.equal(byDate[r.date], r.sales, r.date));
});

test('サンプルデータ: 11/30（月）の朝に動かすと、「先週」の週報が作れる', () => {
  const d = A.parseDailyValues(readCsv('daily.csv')).records;
  const it = A.parseItemValues(readCsv('items.csv')).records;
  const week = A.lastCompletedWeekStart('2026-11-30');
  const r = A.buildWeeklyReport(d, it, week, { topN: 5 });
  assert.equal(r.label, '2026/11/23（月） 〜 11/29（日）');
  assert.equal(r.hasPrevious, true);
  assert.equal(r.ranking.length, 5);
  const itemTotal = it.filter((x) => x.date >= '2026-11-23' && x.date <= '2026-11-29').reduce((s, x) => s + x.amount, 0);
  assert.equal(r.current.sales, itemTotal);
});
