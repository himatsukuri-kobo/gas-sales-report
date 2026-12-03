#!/usr/bin/env node
/**
 * サンプルデータ（架空のカフェの日報 13 週分）を作る。
 * 乱数の種を固定しているので、何度動かしても同じ CSV になる。
 *
 *   node scripts/generate-sample-data.js
 *
 * 出力: sample-data/daily.csv（日報）, sample-data/items.csv（商品別）
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { addDays, dayOfWeek } = require('../src/Aggregate.js');

const START = '2026-08-31'; // 月曜
const WEEKS = 13; // 〜 2026-11-29（日）
const CLOSED_WEEKDAY = 3; // 水曜定休
const EXTRA_CLOSED = ['2026-10-12']; // 臨時休業（設備点検）

// [商品名, カテゴリ, 単価, 1人あたりの注文数の目安]
const ITEMS = [
  ['ブレンドコーヒー', 'ドリンク', 480, 0.42],
  ['カフェラテ', 'ドリンク', 550, 0.30],
  ['紅茶', 'ドリンク', 450, 0.12],
  ['季節のフルーツティー', 'ドリンク', 600, 0.08],
  ['日替わりランチ', 'フード', 980, 0.22],
  ['ナポリタン', 'フード', 850, 0.10],
  ['ホットサンド', 'フード', 680, 0.14],
  ['チーズケーキ', 'スイーツ', 500, 0.15],
  ['季節のケーキ', 'スイーツ', 520, 0.12],
  ['焼き菓子セット', '物販', 1200, 0.04],
];

const WEATHERS = ['晴れ', '晴れ', '晴れ', 'くもり', 'くもり', '雨'];

// 種つきの乱数（mulberry32）
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261203);
const between = (lo, hi) => lo + (hi - lo) * rand();

const dailyRows = [['日付', '曜日', '天気', '客数', '売上', 'メモ']];
const itemRows = [['日付', '商品名', 'カテゴリ', '単価', '数量', '金額']];
const WD = ['日', '月', '火', '水', '木', '金', '土'];

for (let i = 0; i < WEEKS * 7; i++) {
  const date = addDays(START, i);
  const dow = dayOfWeek(date);
  if (dow === CLOSED_WEEKDAY || EXTRA_CLOSED.includes(date)) continue;

  const weather = WEATHERS[Math.floor(rand() * WEATHERS.length)];
  let base = dow === 6 ? 64 : dow === 0 ? 56 : dow === 5 ? 44 : 36;
  base *= 1 + i * 0.002; // 秋に向けて少しずつ増える
  if (weather === '雨') base *= 0.75;
  const memo = [];
  if (date === '2026-10-24') {
    base *= 1.5;
    memo.push('近くの公園でイベント');
  }
  if (date === '2026-10-01') memo.push('季節のケーキをモンブランに変更');
  if (weather === '雨' && rand() < 0.5) memo.push('雨で客足少なめ');
  const customers = Math.round(base * between(0.88, 1.12));

  // 10月からは季節のケーキ（モンブラン）が人気になる
  const autumn = date >= '2026-10-01';
  let sales = 0;
  const todays = [];
  for (const [name, category, price, rate] of ITEMS) {
    let r = rate;
    if (name === '季節のケーキ' && autumn) r *= 1.9;
    if (name === '季節のフルーツティー' && autumn) r *= 0.6;
    if (name === '日替わりランチ' && (dow === 0 || dow === 6)) r *= 0.6; // 土日はランチの注文が少なめ
    const qty = Math.round(customers * r * between(0.75, 1.25));
    if (qty <= 0) continue;
    const amount = qty * price;
    sales += amount;
    todays.push([date.replace(/-/g, '/'), name, category, price, qty, amount]);
  }
  itemRows.push(...todays);
  dailyRows.push([date.replace(/-/g, '/'), WD[dow], weather, customers, sales, memo.join('／')]);
}

const toCsv = (rows) =>
  rows
    .map((r) =>
      r
        .map((v) => {
          const s = String(v);
          return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        })
        .join(','),
    )
    .join('\n') + '\n';

const outDir = path.join(__dirname, '..', 'sample-data');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'daily.csv'), toCsv(dailyRows));
fs.writeFileSync(path.join(outDir, 'items.csv'), toCsv(itemRows));
console.log(`daily.csv: ${dailyRows.length - 1} 行 / items.csv: ${itemRows.length - 1} 行`);
