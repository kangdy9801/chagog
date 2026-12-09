// 2026.12 업데이트: 오늘 날짜 기본값 · 월별 엑셀 다운로드 · 글자 크기 조절
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const path = require('node:path');
const root = path.join(__dirname, '..');
const Ledger = require('../core.js');
const elems = {};
function node(id) {
  if (!elems[id]) elems[id] = { value: '', textContent: '', innerHTML: '', style: {}, hidden: false, disabled: false,
    addEventListener() {}, showModal() { this.open = true; }, close() { this.open = false; }, focus() {}, setSelectionRange() {}, querySelector() { return null; } };
  return elems[id];
}
node('basis').value = '21';
const store = { 'chagog-font-scale': '85' }, rootStyle = {};
const window = { Ledger, ChagogImport: { version: Ledger.version }, CloudLedger: { save: () => true },
  localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
const document = { getElementById: node, documentElement: { style: { setProperty: (k, v) => { rootStyle[k] = v; } } } };
const context = vm.createContext({ window, Ledger, document, crypto: crypto.webcrypto, console, Intl, Date, Number, String, Object, Array, Math, Set, Map,
  confirm: () => true, alert: () => {}, setTimeout: () => {} });
vm.runInContext(fs.readFileSync(path.join(root, 'app.js'), 'utf8'), context);
const today = vm.runInContext('todayStr()', context);
const field = name => (node('fields').innerHTML.match(new RegExp(`name="${name}" type="date" value="([^"]+)"`)) || [])[1];

// 3. 글자 크기: 저장된 값(85%)으로 시작, 가−/가＋/기본 버튼, 70~130% 범위
assert.equal(rootStyle['--fs'], '0.85');
assert.equal(node('fontValue').textContent, '85%');
node('fontUp').onclick(); assert.equal(store['chagog-font-scale'], '90'); assert.equal(rootStyle['--fs'], '0.9');
for (let i = 0; i < 20; i++) node('fontDown').onclick();
assert.equal(node('fontValue').textContent, '70%'); assert.equal(node('fontDown').disabled, true);
node('fontReset').onclick(); assert.equal(node('fontValue').textContent, '100%');

window.LedgerApp.replace({ version: 1, cycleDay: 21, budgets: {}, categoryBudgets: {}, income: [],
  transactions: [
    { id: 't1', date: '2026-11-25', category: '생활', detail: '식비', card: '국민', account: '국민', amount: 30000, discount: 5000, note: '점심, "회식"' },
    { id: 't2', date: '2026-11-21', category: '교통', detail: '버스', card: '올원', account: '농협', amount: 1500, discount: 0 },
    { id: 't3', date: '2026-11-22', category: '', detail: '', amount: null, discount: 0 },
    { id: 't4', date: '2026-10-25', category: '생활', detail: '지난 기간', amount: 9999, discount: 0 },
  ],
  fixed: [{ id: 'f1', date: '2026-11-25', category: '적금', detail: '청년적금', amount: 500000, card: '농협' }] });

// 1. 새 기록 날짜 기본값 = 오늘 (수입·변동지출), 고정지출은 기간 밖이면 기간 시작일
node('month').value = '2026-08';
for (const type of ['income', 'transactions']) {
  node('nav').onclick({ target: { closest: () => ({ dataset: { tab: type } }) } });
  node('add').onclick();
  assert.equal(field('date'), today, `${type} 새 기록 날짜는 오늘`);
}
node('nav').onclick({ target: { closest: () => ({ dataset: { tab: 'fixed' } }) } });
node('add').onclick();
assert.equal(field('date'), Ledger.periodRange('2026-08', 21, {}).start, '고정지출은 지난 기간이면 기간 시작일');
node('month').value = vm.runInContext('nowKey()', context);
node('add').onclick();
assert.equal(field('date'), today, '현재 기간 고정지출은 오늘');
// 수정할 때는 원래 날짜 유지
node('month').value = '2026-11';
node('nav').onclick({ target: { closest: () => ({ dataset: { tab: 'transactions' } }) } });
node('content').onclick({ target: { closest: n => n === 'button' ? { dataset: { edit: 't2' } } : null } });
assert.equal(field('date'), '2026-11-21');
assert.match(node('content').innerHTML, /data-action="export-month"/);

// 2. 월별 엑셀 데이터: 기간 안 거래만, 날짜순, 합계 줄
const rows = JSON.parse(JSON.stringify(window.LedgerApp.exportRows('2026-11')));
assert.deepEqual(rows.tx[0], ['날짜', '구분', '지출 내역', '결제 금액', '할인 및 엔빵', '실지출', '카드', '계좌', '비고']);
assert.deepEqual(rows.tx.slice(1, -1).map(r => r[0]), ['2026-11-21', '2026-11-22', '2026-11-25']);
assert.deepEqual(rows.tx[2].slice(3, 6), ['', 0, '']);   // NA 금액은 빈칸
assert.deepEqual(rows.tx.at(-1).slice(0, 6), ['합계', '', '3건', 31500, 5000, 26500]);
assert.deepEqual(rows.fixed.at(-1).slice(0, 4), ['합계', '', '1건', 500000]);
assert.deepEqual(rows.summary.find(r => r[0] === '지출 합계'), ['지출 합계', 526500]);
assert.ok(!JSON.stringify(rows).includes('지난 기간'));
console.log('update-2026-12 tests passed');
