#!/usr/bin/env node
/**
 * Google アカウントなしで、集計の結果だけを手元で確かめる。
 *
 *   node scripts/preview-report.js            # 最後の週
 *   node scripts/preview-report.js 2026/11/16 # その日を含む週
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const A = require('../src/Aggregate.js');

const readCsv = (name) =>
  fs.readFileSync(path.join(__dirname, '..', 'sample-data', name), 'utf8').trim().split('\n').map((l) => l.split(','));

const daily = A.parseDailyValues(readCsv('daily.csv')).records;
const items = A.parseItemValues(readCsv('items.csv')).records;

const arg = process.argv[2] && A.toDateKey(process.argv[2]);
const lastDate = daily.map((r) => r.date).sort().pop();
const weekStart = A.weekStartOf(arg || lastDate);

const settings = A.resolveSettings({ 店舗名: 'カフェ こもれび（架空）' });
const report = A.buildWeeklyReport(daily, items, weekStart, { topN: settings.topN });
const vars = A.buildTemplateVars(report, settings, A.addDays(weekStart, 7));

console.log('件名: ' + A.renderText(settings.subject, vars));
console.log('');
console.log(A.renderText(settings.body, vars));
console.log('');
console.log('--- 日別 ---');
A.buildDailyTable(report).forEach((r) => console.log(r.join('\t')));
console.log('--- 商品別ランキング ---');
A.buildRankingTable(report).forEach((r) =>
  console.log([r[0], r[1], r[2], A.formatYen(r[3]), (r[4] * 100).toFixed(1) + '%', '前週 ' + r[5]].join('\t')),
);
