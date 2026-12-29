const APP_VERSION = '2026.12.29-1';   // core.js · importer.js 와 같은 값이어야 함
const $ = id => document.getElementById(id);
const { net, period, periodRange, addDays, isDate, sum, stats, budgetStats, budgetIncome, directIncomeAccount, fixedFor, fixedSource, budgetsFor, transferNet, SPENDING_CATEGORIES, spendingCategory, spendingBudgetsFor, spendingReport, spendingItems } = Ledger;
const itemNames = () => spendingItems(data).map(i => i.name);
const blank = () => ({ version: 1, transactions: [], fixed: [], income: [], budgets: {}, categoryBudgets: {}, spendingBudgets: {}, fixedMonths: {}, notes: {}, periodStarts: {}, budgetTransfers: {}, cycleDay: 21 });
let data = blank(), tab = 'dashboard', mode = 'month', search = '', filter = '', editing = null;
// 변동지출 내역 추가 필터 (카드 · 계좌 · 날짜 범위 · 금액 범위 · 정렬)
const noExtra = () => ({ card: '', account: '', from: '', to: '', min: '', max: '', sort: 'date-desc' });
let extra = noExtra();
const EMPTY = '__EMPTY__';
const SORTS = { 'date-desc': ['최신순', (a, b) => b.date.localeCompare(a.date)], 'date-asc': ['오래된순', (a, b) => a.date.localeCompare(b.date)],
  'amount-desc': ['실지출 큰 순', (a, b) => net(b) - net(a)], 'amount-asc': ['실지출 작은 순', (a, b) => net(a) - net(b)] };
const extraActive = () => Object.entries(extra).some(([k, v]) => v !== noExtra()[k]);
const NA_FILTER = '__NA__';
// 지출 계좌 '기타' = 출장비 등으로 별도 충당하는 지출(분류 예산 합계에서 제외).
// 수입에서는 '급여 외 수입'(이월 포함)을 실제 입금 계좌의 예산에 직접 반영한다.
// 기존 '기타' 계좌 수입과 부수입 옮기기 기록도 그대로 지원한다.
const SIDE_ACCOUNT = '기타';
// 출장비·부수입(계좌 기타)을 다른 계좌로 옮겨 쓴 금액 · 그 달에만 적용(다음 달로 이어지지 않음)
// data.sideMoves = { 'YYYY-MM': { 국민: 100000, ... } }
const sideMovesFor = k => data.sideMoves?.[k] || {};
/** 계좌별로 더해지는 출장비·부수입 = 기타는 (부수입 − 옮긴 금액), 다른 계좌는 옮겨 받은 금액 */
function sideShare(k, sideIn) {
  const moves = sideMovesFor(k), moved = Object.values(moves).reduce((a, v) => a + Number(v || 0), 0);
  return { moves, moved, of: acc => (acc === SIDE_ACCOUNT ? sideIn - moved : Number(moves[acc] || 0)) };
}
/** 계좌에 직접 들어온 급여 외 수입과 구버전 '기타' 부수입 옮기기를 합산. */
function incomeForBudgets(st, k) {
  const { main, byAccount } = budgetIncome(st.income);
  const sideIn = Number(byAccount[SIDE_ACCOUNT] || 0), share = sideShare(k, sideIn);
  return { main, byAccount, sideIn, share,
    movedTo: account => account === SIDE_ACCOUNT ? -share.moved : Number(share.moves[account] || 0),
    of: account => Number(byAccount[account] || 0) + (account === SIDE_ACCOUNT ? -share.moved : Number(share.moves[account] || 0)) };
}
/** 이체를 수정·삭제하더라도 수신 예산을 다시 보내 사용한 계좌가 음수가 되지 않도록 확인. */
function negativeTransferAccount(k, rows) {
  const incomes = incomeForBudgets(monthStats(k), k), budgetList = budgetsFor(data, k).list;
  const accounts = new Set(rows.flatMap(t => [t.from, t.to]));
  for (const account of accounts) {
    const budget = Number(budgetList.find(b => b.account === account)?.amount || 0);
    const moved = rows.reduce((n, t) => n + (t.to === account ? t.amount : 0) - (t.from === account ? t.amount : 0), 0);
    if (budget + incomes.of(account) + moved < 0) return account;
  }
  return null;
}
// 카드 이름 통일: 올윈·올인 → 올원
const CARD_ALIAS = { 올윈: '올원', 올인: '올원' };
const cardName = v => (typeof v === 'string' && CARD_ALIAS[v.trim()]) || v;

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const money = v => Math.round(v).toLocaleString('ko-KR'), won = v => money(v) + '원';
const key = () => $('month').value, day = () => +$('basis').value, uid = () => crypto.randomUUID();
const colors = ['#38785d', '#a8c78b', '#e4ae96', '#8bacb1', '#c7bd90', '#b6a2bb', '#7c9483', '#d3b2a4'];
const navs = [['dashboard', '▦', '대시보드'], ['transactions', '↗', '변동지출'], ['cards', '▤', '카드·계좌 예산'], ['details', '◷', '세부 지출 내역'], ['fixed', '▣', '고정지출'], ['income', '↓', '수입 관리']];
const NA = '<span class="na">NA</span>';
const monthLabel = k => `${k.slice(0, 4)}년 ${Number(k.slice(5))}월`;
// 오늘 날짜(YYYY-MM-DD, 로컬 시간 기준)
function todayStr() {
  const fields = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map(p => [p.type, p.value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}
function nowKey() { return period(todayStr(), day(), data.periodStarts); }
const bounds = k => periodRange(k, day(), data.periodStarts);
const monthStats = k => stats(data, k, day(), nowKey());
const yearKeys = () => Array.from({ length: 12 }, (_, i) => `${key().slice(0, 4)}-${pad(i + 1)}`);
// 변동지출 중 아직 비어 있는 칸(NA)이 있는 기록
const incomplete = t => !t.category || !t.detail || t.amount == null || !t.card || !t.account;

$('month').value = nowKey();
$('basis').value = data.cycleDay || 21;

// ---------- 글자 크기 조절 (기기마다 따로 저장) ----------
const FONT_KEY = 'chagog-font-scale', FONT_MIN = 70, FONT_MAX = 130, FONT_STEP = 5;
let fontScale = 100;
try { const v = Number(window.localStorage?.getItem(FONT_KEY)); if (v >= FONT_MIN && v <= FONT_MAX) fontScale = v; } catch {}
function applyFontScale(v) {
  fontScale = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(v / FONT_STEP) * FONT_STEP));
  document.documentElement?.style.setProperty('--fs', String(fontScale / 100));
  if ($('fontValue')) $('fontValue').textContent = `${fontScale}%`;
  if ($('fontDown')) $('fontDown').disabled = fontScale <= FONT_MIN;
  if ($('fontUp')) $('fontUp').disabled = fontScale >= FONT_MAX;
  try { window.localStorage?.setItem(FONT_KEY, String(fontScale)); } catch {}
}
$('fontDown').onclick = () => applyFontScale(fontScale - FONT_STEP);
$('fontUp').onclick = () => applyFontScale(fontScale + FONT_STEP);
$('fontReset').onclick = () => applyFontScale(100);
applyFontScale(fontScale);

function toast(t) { $('toast').textContent = t; $('toast').style.display = 'block'; setTimeout(() => { $('toast').style.display = 'none'; }, 2500); }
function save() { return window.CloudLedger?.save() || false; }
function range(k) {
  const b = bounds(k);
  return `${b.start.replaceAll('-', '.')} – ${b.end.replaceAll('-', '.')}`;
}
function panel(title, body, sub = '', action = '') { return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2><p>${sub}</p></div>${action}</div>${body}</section>`; }
function table(headers, rows, className = '') { return `<div class="table-wrap"><table${className ? ` class="${className}"` : ''}><thead><tr>${headers.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty">아직 기록이 없어요. 첫 내역을 추가해 보세요.</td></tr>`}</tbody></table></div>`; }
function metric(label, v, sub, feature = false) { return `<article class="metric ${feature ? 'featured' : ''}"><label>${label}</label><strong>${money(v)}<em>원</em></strong><p>${sub}</p></article>`; }
function aggregate() {
  const list = yearKeys().map(monthStats);
  return { tx: list.flatMap(x => x.tx), fixed: list.flatMap(x => x.fixed), income: list.flatMap(x => x.income), ...Object.fromEntries(['variable', 'fixedTotal', 'incomeTotal', 'savings', 'chartVariable'].map(k => [k, list.reduce((a, x) => a + x[k], 0)])) };
}
// 고정지출을 모임 / 적금 / 주식 / 그 외로 나눔
const FIXED_PARTS = ['모임', '적금', '주식'];
function fixedParts(rows) {
  const out = Object.fromEntries([...FIXED_PARTS, '그 외'].map(k => [k, 0]));
  rows.forEach(t => { out[FIXED_PARTS.includes(t.category) ? t.category : '그 외'] += net(t); });
  return out;
}
const fixedPartsText = p => FIXED_PARTS.map(k => `${k} ${won(p[k])}`).join(' · ') + (p['그 외'] ? ` · 그 외 ${won(p['그 외'])}` : '');
function groups(rows) { const out = {}; rows.forEach(t => { const c = t.category || 'NA'; out[c] = (out[c] || 0) + net(t); }); return Object.entries(out).sort((a, b) => b[1] - a[1]); }

// 그래프: 변동지출만 (고정지출 전체 제외, 적금 분류 제외)
// 분류별 색: 전체 기록에서 많이 쓴 순서대로 고정 → 어느 달·어느 그래프에서도 같은 분류는 같은 색
const palette = [...colors, '#5f8f9e', '#c99b7c', '#9fb8a0', '#b3a46f', '#a07f9e', '#6f8b6b'];
let colorOrder = null;
function categoryColor(c) {
  if (!colorOrder) colorOrder = groups(data.transactions.filter(t => t.category !== '적금')).map(([k]) => k);
  let i = colorOrder.indexOf(c);
  if (i < 0) { colorOrder.push(c); i = colorOrder.length - 1; }
  return palette[i % palette.length];
}
/** 도넛 그래프 공통: entries = [[이름, 금액], ...] (큰 순서) */
function donutChart(entries, center, colorOf, showAmount = false) {
  const g = entries.filter(x => x[1] > 0), total = g.reduce((a, x) => a + x[1], 0);
  let at = 0;
  const gradient = g.map(([k, n], i) => { const start = at; at += n / total * 100; return `${colorOf(k, i)} ${start}% ${at}%`; }).join(',');
  return `<div class="donut-wrap"><div class="donut" style="background:${total ? `conic-gradient(${gradient})` : '#edf1ea'}"><div><span>${esc(center)}</span><strong>${money(total)}</strong><span>원</span></div></div><div class="donut-key${showAmount ? ' with-amount' : ''}">${g.map(([k, n], i) => `<div class="key-row"><span><i class="dot" style="background:${colorOf(k, i)}"></i>${esc(k)}</span>${showAmount ? `<small>${won(n)}</small>` : ''}<b>${(n / total * 100).toFixed(1)}%</b></div>`).join('') || '<p>기록을 추가하면<br>지출 비중이 표시돼요.</p>'}</div></div>`;
}
function donut(rows) {
  const g = groups(rows.filter(t => t.category !== '적금')).filter(x => x[1] > 0), total = g.reduce((a, x) => a + x[1], 0);
  let at = 0;
  const gradient = g.map(([, n], i) => { const start = at; at += n / total * 100; return `${categoryColor(g[i][0])} ${start}% ${at}%`; }).join(',');
  return `<div class="donut-wrap"><div class="donut" style="background:${total ? `conic-gradient(${gradient})` : '#edf1ea'}"><div><span>변동지출</span><strong>${money(total)}</strong><span>원</span></div></div><div class="donut-key">${g.map(([k, n], i) => `<div class="key-row"><span><i class="dot" style="background:${categoryColor(k)}"></i>${esc(k)}</span><b>${(n / total * 100).toFixed(1)}%</b></div>`).join('') || '<p>기록을 추가하면<br>지출 비중이 표시돼요.</p>'}</div></div>`;
}
let selSeg = null;   // 월별 지출 흐름에서 누른 색: { k: 'YYYY-MM', c: 분류 }
function segmentInfo() {
  if (!selSeg || !yearKeys().includes(selSeg.k)) return '<p class="muted seg-hint">막대의 색을 누르면 그 달 그 분류에 얼마를 썼는지 나와요.</p>';
  const all = monthStats(selSeg.k).tx.filter(t => t.category !== '적금'), rows = all.filter(t => (t.category || 'NA') === selSeg.c);
  const total = sum(rows), monthTotal = sum(all), details = {};
  rows.forEach(t => { const d = t.detail || 'NA'; details[d] = (details[d] || 0) + net(t); });
  const top = Object.entries(details).sort((a, b) => b[1] - a[1]);
  return `<div class="seg-info"><span class="dot" style="background:${categoryColor(selSeg.c)}"></span><div><b>${Number(selSeg.k.slice(5))}월 · ${esc(selSeg.c)} ${won(total)}</b> <span class="muted">그 달 변동지출의 ${monthTotal ? (total / monthTotal * 100).toFixed(1) : 0}% · ${rows.length}건</span>`
    + `<p>${top.slice(0, 5).map(([d, n]) => `${esc(d)} ${won(n)}`).join(' · ')}${top.length > 5 ? ` 외 ${top.length - 5}개` : ''}</p></div><button data-action="seg-close" aria-label="닫기">✕</button></div>`;
}
function annualChart() {
  // 월별 막대를 분류별 색으로 쌓아서 표시 (지출 비중과 같은 색)
  const months = yearKeys().map(k => groups(monthStats(k).tx.filter(t => t.category !== '적금')).filter(x => x[1] > 0));
  const totals = months.map(g => g.reduce((a, x) => a + x[1], 0)), max = Math.max(1, ...totals);
  const order = c => { categoryColor(c); return colorOrder.indexOf(c); };
  const present = [...new Set(months.flatMap(g => g.map(x => x[0])))].sort((a, b) => order(a) - order(b));
  const legend = present.length ? present.map(c => `<span><i class="dot" style="background:${categoryColor(c)}"></i>${esc(c)}</span>`).join('') : '<span>변동지출 · 고정지출 제외</span>';
  return `<div class="legend wrap">${legend}</div><div class="chart">${months.map((g, i) => {
    const segs = [...g].sort((a, b) => order(a[0]) - order(b[0]));
    return `<div class="bar-col"><div class="bars"><div class="bar stack" title="${i + 1}월 변동지출 ${won(totals[i])}" style="height:${totals[i] / max * 150}px">${segs.map(([c, n]) => `<i data-seg="${yearKeys()[i]}|${esc(c)}" class="${selSeg && selSeg.k === yearKeys()[i] && selSeg.c === c ? 'sel' : ''}" title="${i + 1}월 ${esc(c)} ${won(n)}" style="height:${n / totals[i] * 100}%;background:${categoryColor(c)}"></i>`).join('')}</div></div><span>${i + 1}월</span></div>`;
  }).join('')}</div>${segmentInfo()}`;
}
function annualTable() {
  const months = yearKeys().map(k => { const st = monthStats(k); return { st, p: fixedParts(st.fixed) }; });
  const other = months.some(m => m.p['그 외']);
  const head = ['월 / 시작 월 기준', '수입', '변동지출', ...FIXED_PARTS, ...(other ? ['고정 · 그 외'] : []), '고정지출 합계', '월 잔액'];
  return table(head, months.map(({ st: s, p }, i) => {
    const left = s.incomeTotal - s.variable - s.fixedTotal;
    return `<tr><td>${i + 1}월</td><td>${won(s.incomeTotal)}</td><td>${won(s.variable)}</td>${FIXED_PARTS.map(k => `<td>${won(p[k])}</td>`).join('')}${other ? `<td>${won(p['그 외'])}</td>` : ''}<td>${won(s.fixedTotal)}</td><td class="${left < 0 ? 'negative' : ''}">${won(left)}</td></tr>`;
  }).join(''));
}

// ---------- 대시보드: 이번 달 한눈에 ----------
/** 집계 기간 안에서 얼마나 지났는지 (0~1), 남은 일수 */
function periodPace(k) {
  const { start, end } = bounds(k), today = todayStr();
  if (today > end) return { pace: 1, left: 0, done: true };
  if (today < start) return { pace: 0, left: null, done: false };
  const d = date => Date.parse(`${date}T00:00:00Z`), total = Math.round((d(end) - d(start)) / 864e5) + 1;
  const passed = Math.round((d(today) - d(start)) / 864e5) + 1;
  return { pace: Math.min(1, passed / total), left: Math.max(0, total - passed), done: false };
}
/** 분류별 예산: 세부 지출 내역과 같은 7개 변동지출 예산 및 분류 규칙 사용. */
function categoryHealth(k) {
  const st = monthStats(k), budget = spendingBudgetsFor(data, k).map, { pace } = periodPace(k);
  const report = spendingReport(st.tx, budget, spendingItems(data));
  return report.categories.map(x => {
    const ratio = x.budget ? x.spent / x.budget : null;
    let status = 'ok';
    if (x.spent > x.budget) status = 'over';
    else if (ratio >= 0.8 || (pace < 1 && ratio > pace + 0.2)) status = 'warn';
    else if (pace >= 0.5 && ratio < pace - 0.3) status = 'spare';
    return { c: x.category, spent: x.spent, budget: x.budget, usual: 0, ratio, status };
  }).filter(x => x.spent || x.budget)
    .sort((a, b) => ['over', 'warn', 'ok', 'spare'].indexOf(a.status) - ['over', 'warn', 'ok', 'spare'].indexOf(b.status) || b.spent - a.spent);
}
/** 계좌별 잔액 (카드·계좌 예산과 같은 계산) */
function accountHealth(st, k) {
  const budgets = budgetsFor(data, k).list, incomes = incomeForBudgets(st, k);
  const transfers = data.budgetTransfers?.[k] || [], { sideIn, share } = incomes;
  const accounts = [...new Set([...budgets.map(x => x.account),
    ...Object.keys(incomes.byAccount), ...(sideIn || share.moved ? [SIDE_ACCOUNT] : []), ...Object.keys(share.moves),
    ...transfers.flatMap(t => [t.from, t.to])])];
  const allocated = sum(budgets, x => Number(x.amount || 0)), mainIncome = incomes.main;
  return {
    rows: accounts.map(account => {
      const amount = Number(budgets.find(x => x.account === account)?.amount || 0);
      const b = budgetStats(st.tx, account, amount);
      const available = amount + incomes.of(account) + transferNet(data, k, account);
      return { account, amount, money: available, spent: b.used + b.carry, remaining: available - b.used - b.carry };
    }),
    leftover: mainIncome - allocated - st.fixedTotal, mainIncome,
  };
}
const josa = (word, a, b) => { const ch = word.charCodeAt(word.length - 1) - 0xac00; return ch >= 0 && ch <= 11171 && ch % 28 ? a : b; };
/** 한 줄 조언 */
function adviceLine(k) {
  const health = categoryHealth(k), acc = accountHealth(monthStats(k), k), { left, done } = periodPace(k);
  const names = list => list.map(x => x.c).slice(0, 3).join('·');
  const over = health.filter(x => x.status === 'over'), warn = health.filter(x => x.status === 'warn'), spare = health.filter(x => x.status === 'spare');
  const minus = acc.rows.filter(r => r.remaining < 0);
  const parts = [];
  if (over.length) parts.push(`${names(over)}${josa(names(over), '이', '가')} 예산을 넘었어요`);
  if (warn.length) parts.push(done ? `${names(warn)}${josa(names(warn), '은', '는')} 거의 다 썼어요` : `${names(warn)}${josa(names(warn), '은', '는')} 쓰는 속도가 빨라요${left ? ` — 남은 ${left}일은 줄여 보세요` : ''}`);
  if (minus.length) parts.push(`${minus.map(r => r.account).join('·')} 계좌 잔액이 마이너스예요`);
  if (spare.length) parts.push(`${names(spare)}${josa(names(spare), '은', '는')} 여유가 있어요${over.length || warn.length ? ' — 그쪽 예산을 옮겨 써도 돼요' : ''}`);
  if (acc.leftover < 0) parts.push(`수입보다 배정·고정지출이 ${won(-acc.leftover)} 많아요`);
  if (!parts.length) {
    if (!monthStats(k).tx.length) return { tone: 'calm', text: '아직 이 달 변동지출이 없어요. 기록을 추가하면 예산 대비 사용 현황이 표시돼요.' };
    return { tone: 'good', text: health.some(x => x.budget) ? '모든 분류가 예산 안에서 잘 가고 있어요. 지금처럼만 쓰면 돼요 👍' : '세부 지출 내역에서 예산을 설정하면 예산 대비 조언을 드릴 수 있어요.' };
  }
  return { tone: over.length || minus.length || acc.leftover < 0 ? 'bad' : warn.length ? 'warn' : 'good', text: parts.join(' · ') + '.' };
}
/** 지난달 돌아보기 (새 가계부 기간이 시작되면 자동으로 지난 기간 기준) */
function reviewLine(k) {
  const prev = addMonths(k, -1), cur = monthCats(prev);
  if (!cur.has) return '';
  const avg = baseline('avg12', prev), h = categoryHealth(prev), over = h.filter(x => x.status === 'over'), top = h.slice().sort((a, b) => b.spent - a.spent)[0];
  const vs = avg.total ? ` (평소 대비 ${cur.total >= avg.total ? '▲' : '▼'}${Math.abs(Math.round((cur.total - avg.total) / avg.total * 100))}%)` : '';
  return `${Number(prev.slice(5))}월 변동지출 ${won(cur.total)}${vs} · 가장 많이 쓴 분류는 ${top ? `${top.c} ${won(top.spent)}` : '-'}${over.length ? ` · 예산 초과: ${over.map(x => x.c).join(', ')}` : ' · 예산 초과 없음'}`;
}
const STATUS = { over: ['초과', 'bad'], warn: ['주의', 'warn'], ok: ['적정', 'ok'], spare: ['여유', 'good'] };
function glancePanel(s) {
  const k = key(), advice = adviceLine(k), health = categoryHealth(k), acc = accountHealth(s, k), { pace, done, left } = periodPace(k);
  const paceText = done ? '지난 달' : pace === 0 ? '시작 전' : `기간 ${Math.round(pace * 100)}% 지남 · ${left}일 남음`;
  const catRows = health.map(x => {
    const pct = x.budget ? x.spent / x.budget * 100 : null, [label, cls] = STATUS[x.status];
    return `<div class="g-row"><span class="tag">${x.c === 'NA' ? 'NA' : esc(x.c)}</span><div class="g-bar">${x.budget ? `<i class="${cls}" style="width:${Math.min(100, pct)}%"></i>${!done && pace > 0 ? `<em style="left:${pace * 100}%" title="지금까지 지난 기간"></em>` : ''}` : `<i class="none" style="width:${x.usual ? Math.min(100, x.spent / x.usual * 50) : 0}%"></i>`}</div>`
      + `<span class="g-num">${won(x.spent)}<small>${x.budget ? ` / ${won(x.budget)}` : x.usual ? ` · 평소 ${won(x.usual)}` : ''}</small></span><span class="pill ${cls}">${x.budget ? `${label} ${Math.round(pct)}%` : x.status === 'warn' ? '평소보다 많음' : '예산 없음'}</span></div>`;
  }).join('') || '<p class="muted">이 달 변동지출이 아직 없어요.</p>';
  const accRows = acc.rows.map(r => {
    const used = r.money ? r.spent / r.money * 100 : (r.spent ? 100 : 0), cls = r.remaining < 0 ? 'bad' : used > 90 ? 'warn' : 'ok';
    return `<div class="g-row"><b class="g-acc">${esc(r.account)}</b><div class="g-bar"><i class="${cls}" style="width:${Math.min(100, used)}%"></i></div><span class="g-num ${r.remaining < 0 ? 'negative' : ''}">${won(r.remaining)}<small> 남음</small></span></div>`;
  }).join('') || '<p class="muted">카드·계좌 예산을 넣으면 계좌별 잔액이 보여요.</p>';
  const note = data.notes?.[k] || '', review = reviewLine(k);
  return `<section class="panel glance"><div class="panel-head"><div><h2>이번 달 한눈에</h2><p>${range(k)} · ${paceText}</p></div></div>`
    + `<div class="advice ${advice.tone}"><span>💡</span><p>${esc(advice.text)}</p></div>`
    + `<div class="glance-grid"><div><h3>분류별 예산 사용</h3><p class="muted">세부 지출 내역의 7개 예산 기준 · 세로선은 지금까지 지난 기간</p>${catRows}</div>`
    + `<div><h3>계좌별 잔액</h3><p class="muted">카드·계좌 예산 기준</p>${accRows}<div class="g-left ${acc.leftover < 0 ? 'negative' : ''}">${acc.leftover < 0 ? '부족한 금액' : '남는 금액 · 용돈'} <b>${won(Math.abs(acc.leftover))}</b><small>수입 − 계좌 예산 − 고정지출</small></div></div></div>`
    + `<div class="memo"><div class="memo-head"><h3>📝 ${Number(k.slice(5))}월 특이사항</h3><button data-action="note">${note ? '메모 수정' : '메모 쓰기'}</button></div>`
    + `${note ? `<p class="memo-text">${esc(note).replace(/\n/g, '<br>')}</p>` : `<p class="muted">새 가계부 기간이 시작되면 지난 기간을 돌아보며 이번 기간의 특이사항을 적어 두세요.</p>`}`
    + `${review ? `<p class="review">↩ 지난달 돌아보기 · ${esc(review)}</p>` : ''}</div></section>`;
}

function renderDashboard(s) {
  const a = mode === 'year' ? aggregate() : s;
  let html = `<div class="panel-head"><div><h2>${mode === 'year' ? key().slice(0, 4) + '년 한눈에 보기' : Number(key().slice(5)) + '월의 흐름'}</h2><p>${mode === 'year' ? '1월~12월 · 선택한 집계 기준 적용' : range(key())}</p></div><div><button data-mode="month" class="${mode === 'month' ? 'primary' : ''}">월간</button> <button data-mode="year" class="${mode === 'year' ? 'primary' : ''}">연간</button></div></div>`;
  html += `<div class="cards">${metric('총 수입', a.incomeTotal, '수입 내역 자동 합산')}${metric('변동지출', a.variable, '결제 금액 − 할인 및 엔빵')}${metric('고정지출', a.fixedTotal, fixedPartsText(fixedParts(a.fixed)))}${metric('남은 금액', a.incomeTotal - a.variable - a.fixedTotal, '수입 − 변동지출 − 고정지출', true)}</div>`;
  if (mode === 'month') html += glancePanel(s);
  html += `<div class="grid">${panel('월별 지출 흐름', annualChart(), key().slice(0, 4) + '년 · 변동지출 기준 (고정지출·적금 제외) · 색을 누르면 내역')}${panel('지출 비중', donut(a.tx), '변동지출 기준 · 고정지출 제외')}</div>`;
  if (mode === 'year') html += panel('연간 현황표', annualTable(), '월은 집계 기간의 시작 월로 표시합니다.');
  return html;
}

function renderList(s, nav) {
  const listKey = tab === 'transactions' ? 'tx' : tab, all = s[listKey];
  const matches = t => (!filter || (filter === NA_FILTER ? incomplete(t) : (t.category || 'NA') === filter)) &&
    (!search || [t.category, t.detail, t.card, t.account, t.note, t.date].join(' ').toLowerCase().includes(search.toLowerCase()));
  const isTx = tab === 'transactions';
  const pick = (value, chosen) => !chosen || (chosen === EMPTY ? !value : value === chosen);
  const matchesExtra = t => !isTx || (pick(t.card, extra.card) && pick(t.account, extra.account)
    && (!extra.from || t.date >= extra.from) && (!extra.to || t.date <= extra.to)
    && (extra.min === '' || (t.amount != null && net(t) >= +extra.min)) && (extra.max === '' || (t.amount != null && net(t) <= +extra.max)));
  const rows = all.filter(t => matches(t) && matchesExtra(t)).sort(isTx ? SORTS[extra.sort][1] : SORTS['date-desc'][1]);
  const cats = [...new Set(data[tab].map(t => t.category || 'NA'))];
  let html = '';

  if (tab === 'transactions') {
    const missing = all.filter(incomplete);
    if (missing.length) html += `<div class="notice">아직 비어 있는(NA) 칸이 있는 기록이 <b>${missing.length}건</b> 있어요. 금액이 NA인 기록은 0원으로 계산돼요. <button data-action="show-na">NA 기록만 보기</button></div>`;
  }
  if (tab === 'fixed') {
    const src = fixedSource(data, key(), day(), nowKey());
    if (!src.own && src.from) html += `<div class="notice"><b>${monthLabel(src.from)}</b> 고정지출을 이 달에도 그대로 적용하고 있어요. 수정·삭제·추가하면 이 달 내역으로 저장되고, 다음 달부터는 바뀐 내용이 이어서 적용돼요.</div>`;
    else if (!src.own && key() > nowKey()) html += `<div class="notice">아직 시작되지 않은 달이에요. 이 달이 되면 지난달 고정지출이 자동으로 채워져요.</div>`;
    else if (src.own) html += `<div class="notice">이 달 고정지출은 다음 달에도 그대로 이어서 적용돼요. 금액이 바뀌는 달에만 그 달에서 수정하면 돼요.</div>`;
  }

  let cards = metric('선택 월 합계', sum(all), range(key()), true);
  if (tab === 'fixed') {
    const p = fixedParts(all);
    cards += FIXED_PARTS.map(k => metric(k, p[k], k === '주식' && p['그 외'] ? `그 외 고정지출 ${won(p['그 외'])}` : '고정지출 · 그래프 제외')).join('');
  } else {
    if (tab === 'income') {
      // 급여 외 수입(출장비·부수입·용돈·이자·환급 등) 합계
      const pay = all.filter(t => t.category === '급여'), extraRows = all.filter(t => t.category !== '급여');
      const byCat = groups(extraRows).map(([c, n]) => `${esc(c)} ${won(n)}`).join(' · ');
      cards += metric('급여', sum(pay), pay.length + '건');
      cards += metric('급여 외 부수입 합계', sum(extraRows), byCat || '아직 없음');
    }
    cards += metric('현재 조회 합계', sum(rows), rows.length + '건');
    if (tab === 'transactions') cards += metric('할인 및 엔빵', sum(rows, t => +t.discount || 0), '실지출에서 자동 차감');
  }
  html += `<div class="cards">${cards}</div>`;

  const filterOptions = `<option value="">전체 분류</option>${tab === 'transactions' ? `<option value="${NA_FILTER}" ${filter === NA_FILTER ? 'selected' : ''}>NA(미입력) 있는 기록만</option>` : ''}${cats.map(c => `<option value="${esc(c)}" ${filter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}`;
  const head = tab === 'transactions' ? ['날짜', '구분', '지출 내역', '결제 금액', '할인·엔빵', '실지출', '카드', '계좌', '비고', '관리']
    : tab === 'income' ? ['날짜', '구분', '내역', '금액', '입금 수단', '계좌', '비고', '관리'] : ['날짜', '구분', '내역', '금액', '결제수단', '비고', '관리'];
  const body = rows.map(t => {
    const isTx = tab === 'transactions';
    const cell = (v, empty) => (v ? esc(v) : empty);
    return `<tr><td>${esc(t.date)}${t.dateInferred ? ' *' : ''}${t.inherited ? ' <span class="muted" title="지난달에서 자동 적용">↻</span>' : ''}</td>`
      + `<td>${t.category ? `<span class="tag">${esc(t.category)}</span>` : NA}</td>`
      + `<td>${cell(t.detail, isTx ? NA : '')}</td>`
      + `<td>${t.amount == null ? NA : won(t.amount)}</td>`
      + (isTx ? `<td>${won(t.discount || 0)}</td><td><b>${t.amount == null ? NA : won(net(t))}</b></td>` : '')
      + `<td>${cell(t.card, isTx ? NA : '—')}</td>`
      + (isTx ? `<td>${cell(t.account, NA)}</td>` : tab === 'income' ? `<td>${cell(t.account, '—')}</td>` : '')
      + `<td>${cell(t.note, '—')}</td>`
      + `<td><button data-edit="${esc(t.id)}">수정</button><button data-delete="${esc(t.id)}">삭제</button></td></tr>`;
  }).join('');
  let filterBar = `<div class="filters"><input id="search" placeholder="내역, 카드, 비고 검색" value="${esc(search)}" aria-label="내역 검색"><select id="filter" aria-label="분류 필터">${filterOptions}</select></div>`;
  if (isTx) {
    const choices = (field, label) => {
      const values = [...new Set(all.map(t => t[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
      return `<select data-extra="${field}" aria-label="${label} 필터"><option value="">전체 ${label}</option>${values.map(v => `<option value="${esc(v)}" ${extra[field] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}${all.some(t => !t[field]) ? `<option value="${EMPTY}" ${extra[field] === EMPTY ? 'selected' : ''}>${label} NA</option>` : ''}</select>`;
    };
    const [start, end] = range(key()).split(' – ').map(x => x.replaceAll('.', '-'));
    filterBar += `<div class="filters extra-filters">${choices('card', '카드')}${choices('account', '계좌')}`
      + `<label>날짜<input type="date" data-extra="from" value="${esc(extra.from)}" min="${start}" max="${end}" aria-label="시작 날짜"><span>~</span><input type="date" data-extra="to" value="${esc(extra.to)}" min="${start}" max="${end}" aria-label="끝 날짜"></label>`
      + `<label>실지출<input type="number" min="0" step="1000" data-extra="min" value="${esc(extra.min)}" placeholder="최소" aria-label="최소 실지출"><span>~</span><input type="number" min="0" step="1000" data-extra="max" value="${esc(extra.max)}" placeholder="최대" aria-label="최대 실지출"></label>`
      + `<select data-extra="sort" aria-label="정렬">${Object.entries(SORTS).map(([k, [label]]) => `<option value="${k}" ${extra.sort === k ? 'selected' : ''}>${label}</option>`).join('')}</select>`
      + `<button data-action="reset-filters"${extraActive() || filter || search ? '' : ' hidden'}>필터 초기화</button>` + `</div>`;
  }
  html += panel(nav[2] + ' 내역', filterBar + table(head, body, 'ledger-table'),
    tab === 'fixed' ? `현재 조회 ${rows.length}건 · ${won(sum(rows))} · ↻ 표시는 지난달에서 자동 적용된 항목이에요.` : '* 원본 날짜가 없는 항목은 해당 시트 시작일로 배정했습니다.', `${tab === 'income' ? '' : '<button data-action="export-month">⬇ 이 달 엑셀 다운로드</button> '}<button data-action="import-rows">📋 엑셀 가져오기</button>`);
  return html;
}

/** 지금 달보다 뒤에 예산을 처음 입력한 달 (앞선 달로 가져오기용) */
function laterBudgetMonth() {
  return Object.keys(data.budgets).filter(k => k > key() && Array.isArray(data.budgets[k]) && data.budgets[k].length).sort()[0] || null;
}
function renderCards(s) {
  const k = key(), b = budgetsFor(data, k), budgets = b.list;
  const incomes = incomeForBudgets(s, k), { sideIn, share } = incomes;
  const transfers = data.budgetTransfers?.[k] || [];
  const mainIncome = incomes.main, allocated = sum(budgets, x => Number(x.amount || 0));
  const leftover = mainIncome - allocated - s.fixedTotal;
  const accountNames = [...new Set([...budgets.map(x => x.account),
    ...Object.keys(incomes.byAccount), ...(sideIn || share.moved ? [SIDE_ACCOUNT] : []), ...Object.keys(share.moves),
    ...transfers.flatMap(t => [t.from, t.to])])];
  const known = new Set(accountNames), missing = s.tx.filter(t => !known.has(t.account));
  const directTotal = sum(s.income) - mainIncome;
  let html = `<div class="cards">${metric('이번 달 수입', mainIncome, directTotal ? `계좌별 부수입·이월 ${won(directTotal)} 제외` : '계좌별 부수입·이월 제외')}${metric('계좌 예산 배정', allocated, budgets.map(x => `${esc(x.account)} ${won(x.amount)}`).join(' · ') || '아직 배정 없음')}${metric('고정지출', s.fixedTotal, fixedPartsText(fixedParts(s.fixed)))}${metric(leftover < 0 ? '부족한 금액' : '남는 금액 · 용돈', Math.abs(leftover), leftover < 0 ? '수입보다 배정·고정지출이 많아요' : '수입 − 계좌 예산 − 고정지출', true)}</div>`;
  html += `<div class="notice">수입 관리의 <b>급여</b>는 이번 달 수입에서 예산으로 배정하고, <b>급여 외 수입(이월·출장비·부수입 등)</b>은 수입에 적은 <b>계좌</b>의 출장비·부수입·이월 칸에 직접 반영돼요. 지난달 잔액을 자동으로 이월하지는 않으므로 실제 이월액은 수입 관리에서 한 번만 기록해 주세요. 기존 <b>기타</b> 계좌 부수입 옮기기도 유지됩니다. 계좌 간 이체는 별도 예산 이동이며 수입으로 중복 계산하지 않아요.</div>`;
  if (!b.own && b.from) html += `<div class="notice"><b>${monthLabel(b.from)}</b> 배정 예산을 이 달에도 그대로 적용하고 있어요. 예산을 수정하면 이 달부터 다음 달에도 적용되지만, 계좌 간 이체는 <b>현재 기간에만</b> 적용됩니다.</div>`;
  else if (b.own && budgets.length) html += `<div class="notice">이 달의 배정 예산은 다음 달에도 그대로 이어집니다. 계좌 간 이체 내역은 다음 달로 이월되지 않습니다.</div>`;
  const later = laterBudgetMonth();
  if (!b.own && !b.from) html += `<div class="notice">이 달에는 아직 계좌 예산이 없어요.${later ? ` <button data-action="copy-budgets">${monthLabel(later)} 예산 그대로 가져오기</button>` : ''} 위의 <b>＋ 계좌 예산</b>으로 추가할 수도 있어요.</div>`;
  const rows = accountNames.map(account => {
    const budget = budgets.find(x => x.account === account), amount = Number(budget?.amount || 0);
    const r = budgetStats(s.tx, account, amount), inc = incomes.of(account), moved = transferNet(data, k, account);
    const available = amount + inc + moved, remaining = available - r.used - r.carry;
    const ownIncome = Number(incomes.byAccount[account] || 0), sideMoved = incomes.movedTo(account);
    const incomeDetails = groups(s.income.filter(t => directIncomeAccount(t) === account))
      .map(([category, amount]) => `${esc(category)} ${won(amount)}`);
    if (sideMoved > 0) incomeDetails.push(`기타에서 옮김 ${won(sideMoved)}`);
    if (sideMoved < 0) incomeDetails.push(`기타에서 옮김 −${won(-sideMoved)}`);
    const incomeText = (inc || ownIncome || sideMoved) ? `${won(inc)}${incomeDetails.length ? `<small class="muted">${incomeDetails.join(' · ')}</small>` : ''}` : '<span class="muted">-</span>';
    const movedText = moved ? `<b class="${moved < 0 ? 'negative' : 'positive'}">${moved > 0 ? '+' : '−'}${won(Math.abs(moved))}</b>` : '<span class="muted">-</span>';
    const manage = (budget ? `<button data-edit="${esc(budget.id)}">예산 수정</button><button data-delete="${esc(budget.id)}">삭제</button>` : `<button data-add-budget="${esc(account)}">예산 추가</button>`)
      + `<button data-action="transfer-new" data-from="${esc(account)}">이체</button>`
      + (account === SIDE_ACCOUNT && (sideIn || share.moved) ? '<button data-action="side-move">부수입 옮기기</button>' : '');
    return `<tr><td><b>${esc(account)}</b></td><td>${won(amount)}</td><td class="income-cell">${incomeText}</td><td>${movedText}</td><td><b>${won(available)}</b></td><td>${won(r.used)}</td><td>${won(r.carry)}</td><td class="${remaining < 0 ? 'negative' : ''}"><b>${won(remaining)}</b></td><td>${manage}</td></tr>`;
  }).join('');
  html += panel('카드·계좌별 예산', table(['계좌 / 결제수단', '배정 예산', '출장비·부수입·이월', '이체 (옮기기)', '이체 후 예산', '이번 달 사용', '이월·기타 지출', '잔여 예산', '관리'], rows),
    '잔여 예산 = 이체 후 예산 − 이번 달 사용 − 이월·기타 지출', '<button class="primary" data-action="transfer-new">＋ 계좌 간 이체</button>');
  if (transfers.length) html += panel('이번 기간 계좌 간 이체 기록', table(['보낸 계좌', '받은 계좌', '금액', '관리'], transfers.map(t => `<tr><td>${esc(t.from)}</td><td>${esc(t.to)}</td><td><b>${won(t.amount)}</b></td><td><button data-transfer-edit="${esc(t.id)}">수정</button><button data-transfer-delete="${esc(t.id)}">삭제</button></td></tr>`).join('')),
    '이체는 선택한 기간에만 적용되며 배정 예산 총액은 바뀌지 않습니다.');
  if (missing.length) html += `<div class="notice">예산에 연결되지 않은 거래 ${missing.length}건 · ${won(sum(missing))}. 거래의 계좌 구분을 수정하거나 해당 계좌의 예산을 추가해 주세요.</div>`;
  html += panel('실제 카드별 사용 내역', table(['카드', '건수', '실지출'], [...new Set(s.tx.map(t => t.card || ''))].map(c => {
    const rows = s.tx.filter(t => (t.card || '') === c);
    return `<tr><td>${c ? esc(c) : NA}</td><td>${rows.length}건</td><td>${won(sum(rows))}</td></tr>`;
  }).join('')), '입력된 카드 구분으로 자동 집계');
  return html;
}

// ---------- 세부지출내역: 월간·연간 비교 ----------
// 비교는 변동지출 기준(적금 분류 제외 · 고정지출 제외), 그래프와 같은 기준
const addMonths = (k, n) => { const [y, m] = k.split('-').map(Number), d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
function monthCats(k) {
  const rows = monthStats(k).tx.filter(t => t.category !== '적금'), cats = {};
  rows.forEach(t => { const c = t.category || 'NA'; cats[c] = (cats[c] || 0) + net(t); });
  return { key: k, total: sum(rows), cats, has: rows.length > 0 };
}
const BASES = {
  prev: ['지난달', k => [addMonths(k, -1)]],
  avg3: ['최근 3개월 평균', k => [1, 2, 3].map(i => addMonths(k, -i))],
  avg12: ['최근 12개월 평균', k => Array.from({ length: 12 }, (_, i) => addMonths(k, -i - 1))],
  lastyear: ['작년 같은 달', k => [addMonths(k, -12)]],
};
/** 비교 기준: 평균은 기록이 있는 달만으로 계산(가계부 시작 전 빈 달은 제외) */
function baseline(name, k) {
  const months = BASES[name][1](k).map(monthCats).filter(m => m.has), n = months.length, cats = {};
  months.forEach(m => Object.entries(m.cats).forEach(([c, v]) => { cats[c] = (cats[c] || 0) + v / n; }));
  return { label: BASES[name][0], n, total: n ? months.reduce((a, m) => a + m.total, 0) / n : null, cats };
}
// ---------- 세부 지출 내역: 예산 비교 · 필터 · 접기/펼치기 ----------
const SPENDING_FILTER_DEFAULT = () => ({ category: '', status: '', sort: 'original', query: '' });
let spendingFilter = SPENDING_FILTER_DEFAULT();
const spendingExpanded = new Set();
const SPENDING_STATUS = { over: ['초과', 'bad'], warn: ['주의', 'warn'], ok: ['여유', 'good'], unused: ['미사용', 'neutral'] };
const spendingSourceCategory = { 데이트: '데이트', 교통: '교통', 생활비: '생활', 통신비: '통신', 운동: '운동', 회사: '회사', '그 외': '기타' };
function spendingDetailRows(item, query = '') {
  const q = query.trim().toLowerCase();
  const categoryHit = item.category.toLowerCase().includes(q);
  const rows = item.transactions.filter(t => !q || categoryHit
    || [t.date, t.category, t.detail, t.card, t.account, t.note].some(x => String(x || '').toLowerCase().includes(q)));
  const byDetail = new Map();
  for (const t of rows) {
    const name = t.detail || '미분류';
    byDetail.set(name, (byDetail.get(name) || 0) + net(t));
  }
  const chips = [...byDetail.entries()].sort((a, b) => b[1] - a[1])
    .map(([label, amount]) => `<span class="spending-chip">${esc(label)} <b>${won(amount)}</b></span>`).join('');
  const transactions = [...rows].sort((a, b) => b.date.localeCompare(a.date) || String(a.id).localeCompare(String(b.id)));
  const trs = transactions.map(t => `<tr><td>${esc(t.date)}</td><td><b>${t.detail ? esc(t.detail) : NA}</b>${t.category && spendingCategory(t, spendingItems(data)) !== t.category ? `<small>원래 분류: ${esc(t.category)}</small>` : ''}</td>`
    + `<td>${t.note ? esc(t.note) : '<span class="muted">—</span>'}</td>`
    + `<td>${t.card ? esc(t.card) : NA}<small>${t.account ? esc(t.account) : '계좌 미입력'}</small></td>`
    + `<td class="spending-cell-amount">${t.amount == null ? NA : `<strong>${won(net(t))}</strong>${t.discount ? `<small>할인·엔빵 ${won(t.discount)}</small>` : ''}`}</td>`
    + `<td><button type="button" data-spending-edit="${esc(t.id)}">수정</button></td></tr>`).join('');
  return `<div class="spending-detail-body"><div class="spending-detail-top"><div><h3>세부 사용 내역 <span>${rows.length}건${query ? ` / 전체 ${item.count}건` : ''}</span></h3><p>변동지출 탭에 저장된 실제 거래를 표시합니다.</p></div>`
    + `<button type="button" data-spending-add="${esc(item.category)}">＋ 지출 기록</button></div>`
    + (chips ? `<div class="spending-chips">${chips}</div>` : '')
    + (transactions.length ? `<div class="table-wrap"><table class="spending-transactions"><thead><tr><th>날짜</th><th>세부 내역</th><th>메모</th><th>카드 / 계좌</th><th class="spending-cell-amount">실지출</th><th>관리</th></tr></thead><tbody>${trs}</tbody></table></div>`
      : `<p class="spending-empty">${query ? '검색 조건에 맞는 세부 기록이 없어요.' : '아직 이 분류에 기록된 변동지출이 없어요.'}</p>`)
    + `</div>`;
}
function spendingItem(item) {
  const label = SPENDING_STATUS[item.status], percent = item.budget ? `${Math.round(item.rate)}%` : item.spent ? '예산 0원' : '0%';
  const progress = item.budget ? Math.min(100, Math.max(0, item.rate)) : item.spent ? 100 : 0;
  const openKey = `${key()}:${item.category}`;
  return `<details class="spending-item ${label[1]}" data-spending-group="${esc(openKey)}" ${spendingExpanded.has(openKey) ? 'open' : ''}>`
    + `<summary class="spending-item-summary" aria-label="${esc(item.category)} 세부 사용 내역 보기"><span class="spending-category"><span class="spending-bullet" style="background:${categoryColor(item.category)}"></span><span><b>${esc(item.category)}</b><small>${item.count}건 <span class="spending-status ${label[1]}">${label[0]}</span></small></span></span>`
    + `<span class="spending-value"><small>월 예산</small><b>${won(item.budget)}</b></span>`
    + `<span class="spending-value"><small>실제 지출</small><b>${won(item.spent)}</b></span>`
    + `<span class="spending-value ${item.remaining < 0 ? 'over' : ''}"><small>${item.remaining < 0 ? '예산 초과' : '남은 예산'}</small><b>${won(Math.abs(item.remaining))}</b></span>`
    + `<span class="spending-usage"><span><small>사용률</small><b>${percent}</b></span><span class="spending-track"><i style="width:${progress}%"></i></span></span>`
    + `<span class="spending-chevron" aria-hidden="true">⌄</span></summary>`
    + spendingDetailRows(item, spendingFilter.query) + `</details>`;
}
function renderDetails(s) {
  const info = spendingBudgetsFor(data, key()), report = spendingReport(s.tx, info.map, spendingItems(data)), filter = spendingFilter;
  const totalPct = report.budget ? `${Math.round(report.rate)}%` : report.spent ? '예산 0원' : '0%';
  const totalLeft = report.remaining < 0 ? `초과 ${won(-report.remaining)}` : `잔여 ${won(report.remaining)}`;
  const source = info.own ? '이 기간에 직접 저장한 예산' : info.from ? `${monthLabel(info.from)} 예산을 이어받아 적용 중` : '기본 예산 적용 중';
  const statusOpts = [['', '전체 상태'], ...Object.entries(SPENDING_STATUS).map(([id, [label]]) => [id, label])];
  const sortOpts = [['original', '예산 항목 순'], ['spent', '지출 많은 순'], ['remaining', '잔여 예산 적은 순'], ['usage', '사용률 높은 순']];
  const select = (id, title, options, active) => `<label>${title}<select id="${id}">${options.map(([v, label]) => `<option value="${esc(v)}" ${active === v ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>`;
  let visible = report.categories.filter(r => (!filter.category || r.category === filter.category)
    && (!filter.status || r.status === filter.status)
    && (!filter.query || r.category.toLowerCase().includes(filter.query.toLowerCase()) || r.transactions.some(t =>
      [t.date, t.category, t.detail, t.card, t.account, t.note].some(v => String(v || '').toLowerCase().includes(filter.query.toLowerCase())))));
  if (filter.sort !== 'original') {
    const sorters = { spent: (a, b) => b.spent - a.spent, remaining: (a, b) => a.remaining - b.remaining,
      usage: (a, b) => b.rate - a.rate };
    visible = visible.sort((a, b) => sorters[filter.sort](a, b) || itemNames().indexOf(a.category) - itemNames().indexOf(b.category));
  }
  const progress = report.budget ? Math.min(100, Math.max(0, report.rate)) : report.spent ? 100 : 0;
  return `<section class="panel spending-overview"><div class="panel-head"><div><h2>변동지출 예산 한눈에 보기</h2><p>${range(key())} · ${source}</p></div><button type="button" class="primary" data-action="spending-budget">✎ 예산 편집</button></div>`
    + `<div class="spending-metrics"><div><span>이번 기간 총예산</span><strong>${won(report.budget)}</strong></div><div><span>실제 변동지출</span><strong>${won(report.spent)}</strong></div><div class="${report.remaining < 0 ? 'negative' : ''}"><span>${report.remaining < 0 ? '예산 초과' : '남은 예산'}</span><strong>${won(Math.abs(report.remaining))}</strong></div><div><span>예산 사용률</span><strong>${totalPct}</strong></div></div>`
    + `<div class="spending-overall"><div><span>전체 예산 진행률</span><b>${totalLeft}</b></div><div class="spending-track"><i class="${report.remaining < 0 ? 'over' : ''}" style="width:${progress}%"></i></div></div>`
    + `<p class="spending-note">변동지출에 등록된 거래의 <b>실지출(결제 금액 − 할인·엔빵)</b>을 자동 합산합니다. 고정지출은 제외하며 계좌 ‘기타’ 지출도 포함합니다. 항목 이름은 <b>✎ 예산 편집</b>에서 바꾸거나 추가·삭제할 수 있고, 어느 항목에도 없는 기록은 ‘그 외’에 표시합니다.</p></section>`
    + `<section class="panel spending-breakdown"><div class="panel-head"><div><h2>항목별 예산 비교</h2><p>접힌 항목을 누르면 세부 사용 내역이 표로 열립니다. · ${visible.length}/${report.categories.length}개 항목 표시</p></div><div class="spending-quick-actions"><button type="button" data-action="spending-expand">모두 펼치기</button><button type="button" data-action="spending-collapse">모두 접기</button></div></div>`
    + `<div class="spending-filters">${select('spendingCategoryFilter', '분류', [['', '전체 분류'], ...itemNames().map(c => [c, c])], filter.category)}`
    + `${select('spendingStatusFilter', '상태', statusOpts, filter.status)}${select('spendingSort', '정렬', sortOpts, filter.sort)}`
    + `<label class="spending-search">세부 내역 검색<input type="search" id="spendingSearch" value="${esc(filter.query)}" placeholder="예: 식비, 카드, 메모" aria-label="세부 내역 검색"></label>`
    + `<button type="button" data-action="spending-reset">초기화</button></div>`
    + `<div class="spending-list-header" aria-hidden="true"><span>분류</span><span>월 예산</span><span>실제 지출</span><span>남은 예산</span><span>사용률</span><span></span></div>`
    + `<div class="spending-list">${visible.map(spendingItem).join('') || '<div class="spending-empty">조건에 맞는 분류가 없어요. 필터를 초기화해 보세요.</div>'}</div>`
    + `<p class="spending-footnote">예산과 실제 지출의 합계는 필터와 관계없이 선택한 기간 전체를 기준으로 계산합니다. 세부 내역 검색은 보이는 기록만 좁혀 줍니다.</p></section>`;
}

function render() {
  colorOrder = null;
  const nav = navs.find(n => n[0] === tab);
  $('title').textContent = nav[2];
  $('subtitle').textContent = tab === 'dashboard' ? '기록은 간단하게, 돈의 흐름은 한눈에.' : range(key()) + ' · 입력 즉시 모든 현황에 반영됩니다.';
  $('periodSummary').textContent = `조회 기간 ${range(key())}`;
  $('editPeriod').disabled = day() === 1;
  $('editPeriod').title = day() === 1 ? '달력 월 기준에서는 시작·종료 날짜가 고정됩니다.' : '선택한 가계부 기간의 시작일과 종료일을 직접 설정합니다.';
  $('nav').innerHTML = navs.map(([id, icon, label]) => `<button data-tab="${id}" class="${id === tab ? 'active' : ''}">${icon}　${label}</button>`).join('');
  $('add').textContent = tab === 'cards' ? '＋ 계좌 예산' : tab === 'fixed' ? '＋ 고정지출' : tab === 'income' ? '＋ 수입 기록' : '＋ 지출 기록';
  let html = '';
  // GitHub에 일부 파일만 올라가 예전 파일과 섞이면 화면이 깨질 수 있어 먼저 확인
  const stale = [['core.js', Ledger.version], ['importer.js', window.ChagogImport?.version]].filter(([, v]) => v !== APP_VERSION).map(([f]) => f);
  if (stale.length) html += `<div class="notice error-notice"><b>${stale.join(', ')}</b> 파일이 예전 버전이에요. 바뀐 파일을 GitHub에 함께 올린 뒤 Ctrl+Shift+R로 새로고침해 주세요.</div>`;
  if ($('appVersion')) $('appVersion').textContent = `버전 ${APP_VERSION}`;
  try {
  const s = monthStats(key());
  if (!data.transactions.length && !data.fixed.length && !data.income.length) html += `<div class="notice"><b>나의 가계부를 시작해 보세요.</b> ‘데이터 불러오기’에서 백업 JSON 파일을 선택하면 기존 기록이 연결됩니다. <button data-action="import">불러오기</button></div>`;
  if (tab === 'dashboard') html += renderDashboard(s);
  else if (['transactions', 'fixed', 'income'].includes(tab)) html += renderList(s, nav);
  else if (tab === 'cards') html += renderCards(s);
  else html += renderDetails(s);
  } catch (error) {
    // 화면을 그리다 문제가 생기면 이전 탭 내용이 남지 않도록 안내를 대신 보여 줌
    console.error(error);
    html += `<div class="notice error-notice">이 화면을 그리는 중 문제가 생겼어요. 바뀐 파일이 모두 GitHub에 올라갔는지 확인하고 Ctrl+Shift+R로 새로고침해 주세요. 계속되면 이 문구를 캡처해서 알려 주세요.<br><span class="muted">${esc(error?.message || error)}</span></div>`;
  }
  $('content').innerHTML = html;
}

// ---------- 이 달 내역으로 고정(materialize) ----------
// 지난달에서 이어받아 보이는 고정지출·예산을 수정하려면, 먼저 이 달 내역으로 복사한다.
function ownFixedMonth() {
  const k = key(), src = fixedSource(data, k, day(), nowKey());
  if (!src.own) {
    for (const t of fixedFor(data, k, day(), nowKey())) {
      const { inherited, ...row } = t;
      data.fixed.push(row);
    }
  }
  (data.fixedMonths ??= {})[k] = true;
}
function ownBudgets() {
  const k = key(), b = budgetsFor(data, k);
  if (!b.own) data.budgets[k] = JSON.parse(JSON.stringify(b.list));
  return data.budgets[k];
}

// ---------- 입력 폼 ----------
const SUGGEST = {
  transactions: ['데이트', '교통', '생활비', '통신비', '운동', '회사', '그 외', '생활', '통신', '이벤트', '이월', '기타'],
  fixed: ['적금', '주식', '모임', '통신', '보험', '월세', '구독'],
  income: ['급여', '이월', '출장비', '부수입', '용돈', '이자', '환급', '기타'],
};
function openPeriodForm() {
  if (day() !== 21) return toast('달력 월은 매월 1일~말일로 고정됩니다. 가계부 월을 선택해 주세요.');
  editing = { id: null, type: 'period' };
  const { start, end } = bounds(key());
  $('dialogTitle').textContent = `${monthLabel(key())} · 가계부 기간 설정`;
  $('fields').innerHTML = `<label>시작 날짜<input name="start" type="date" value="${start}" required></label>`
    + `<label>종료 날짜 (포함)<input name="end" type="date" value="${end}" required></label>`
    + `<p class="muted wide">21일이 토·일요일이면 직전 금요일이 기본 시작일입니다. 날짜를 직접 정하면 <b>이전 기간의 종료일과 다음 기간의 시작일도 자동으로 연결</b>되어 거래가 두 기간에 중복 집계되지 않아요. 고정지출 반복 날짜도 변경된 기간에 맞춥니다.</p>`
    + `<button type="button" id="resetPeriod" class="wide">↻ 이 기간을 자동 기준으로 되돌리기</button>`;
  $('formError').textContent = '';
  $('dialog').showModal();
}
function openTransferForm(id = null, from = '') {
  editing = { id, type: 'transfer' };
  const k = key(), old = (data.budgetTransfers?.[k] || []).find(x => x.id === id);
  const accounts = [...new Set([...budgetsFor(data, k).list.map(x => x.account),
    ...monthStats(k).income.filter(t => t.account).map(t => t.account),
    ...(data.budgetTransfers?.[k] || []).flatMap(t => [t.from, t.to])])];
  $('dialogTitle').textContent = `${id ? '계좌 간 이체 수정' : '계좌 간 이체'} · ${monthLabel(k)}`;
  $('fields').innerHTML = `<label>보내는 계좌<input name="from" value="${esc(old?.from || from)}" list="transferAccounts" required placeholder="예) 국민"></label>`
    + `<label>받는 계좌<input name="to" value="${esc(old?.to || '')}" list="transferAccounts" required placeholder="예) 농협 · 온통대전"></label>`
    + `<label class="wide">옮길 금액 (원)<input name="amount" type="number" min="1" step="1" required value="${old?.amount || ''}" placeholder="예) 200000"></label>`
    + `<datalist id="transferAccounts">${accounts.map(a => `<option value="${esc(a)}">`).join('')}</datalist>`
    + `<p class="muted wide">실제 송금이 아닌 가계부의 예산 이동 기록입니다. 받은 계좌는 예산을 따로 배정하지 않았어도 자동으로 표시돼요. 최초 배정 예산은 유지되고, 선택한 기간에만 반영됩니다.</p>`;
  $('formError').textContent = '';
  $('dialog').showModal();
}
function openSpendingBudgetForm() {
  editing = { id: null, type: 'spending-budget' };
  const budget = spendingBudgetsFor(data, key());
  $('dialogTitle').textContent = `변동지출 예산 편집 · ${monthLabel(key())}`;
  const field = (label, name, type, value, extra = '') => `<label>${label}<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${type === 'number' ? 'min="0" step="1"' : 'maxlength="20"'} ${extra}></label>`;
  $('fields').innerHTML = spendingItems(data).map(i => field('항목 이름', `name:${i.id}`, 'text', i.name, i.name === '그 외' ? 'readonly' : '')
      + field(`${esc(i.name)} 예산 (원)`, `spend:${i.name}`, 'number', Number(budget.map[i.name] || 0), 'required')).join('')
    + [1, 2].map(n => field('새 항목 이름 (선택)', `newName${n}`, 'text', '') + field('새 항목 예산 (원)', `newAmount${n}`, 'number', '')).join('')
    + `<p class="muted wide">이름을 고치면 기존 기록도 새 이름으로 모이고, 이름을 비우면 항목이 삭제돼요(기록은 ‘그 외’로 이동). <b>이름·추가·삭제는 모든 기간</b>에, <b>예산 금액은 선택한 기간부터</b> 적용돼요. 새 항목은 한 번에 2개까지 추가할 수 있어요.</p>`;
  $('formError').textContent = '';
  $('dialog').showModal();
}
function openNoteForm() {
  editing = { id: null, type: 'note' };
  $('dialogTitle').textContent = `${monthLabel(key())} 특이사항`;
  $('fields').innerHTML = `<label class="wide">이번 달에 있었던 일, 다음 달에 신경 쓸 점<textarea name="note" rows="7" maxlength="3000" placeholder="예) 9월은 추석·결혼식으로 이벤트 지출이 많았음. 10월은 생활비를 40만원 안으로.">${esc(data.notes?.[key()] || '')}</textarea></label><p class="muted wide">↩ ${esc(reviewLine(key()) || '지난달 기록이 없어요.')}</p>`;
  $('formError').textContent = '';
  $('dialog').showModal();
}
function openSideMoveForm() {
  editing = { id: null, type: 'side-move' };
  const k = key(), sideIn = incomeForBudgets(monthStats(k), k).sideIn, moves = sideMovesFor(k);
  const accounts = [...new Set([...budgetsFor(data, k).list.map(b => b.account), ...Object.keys(moves)])].filter(a => a !== SIDE_ACCOUNT);
  $('dialogTitle').textContent = `부수입 옮기기 · ${monthLabel(k)}`;
  $('fields').innerHTML = `<p class="muted wide" style="grid-column:1/-1">이 달 출장비·부수입(계좌 기타) <b>${won(sideIn)}</b> 중 다른 계좌로 옮겨 쓸 금액을 넣어 주세요. 남은 금액은 기타 계좌에 그대로 남아요. 이 달에만 적용돼요.</p>`
    + (accounts.map(a => `<label>${esc(a)}<input name="mv:${esc(a)}" type="number" min="0" step="1" value="${Number(moves[a] || 0)}"></label>`).join('')
      || '<p class="muted" style="grid-column:1/-1">옮길 계좌 예산이 없어요. 먼저 ＋ 계좌 예산으로 계좌를 추가해 주세요.</p>');
  $('formError').textContent = '';
  $('dialog').showModal();
}
function openForm(id = null, type = tab, prefill = {}) {
  if (type === 'period') return openPeriodForm();
  if (type === 'transfer') return openTransferForm(id, prefill.from || '');
  if (type === 'side-move') return openSideMoveForm();
  if (type === 'spending-budget') return openSpendingBudgetForm();
  if (type === 'note') return openNoteForm();
  if (!['transactions', 'fixed', 'income', 'cards'].includes(type)) type = 'transactions';
  editing = { id, type };
  const s = monthStats(key());
  let row = type === 'cards' ? budgetsFor(data, key()).list.find(x => x.id === id)
    : type === 'fixed' ? s.fixed.find(x => x.id === id)
      : data[type].find(x => x.id === id);
  row = row || { ...prefill };
  const tx = type === 'transactions';
  $('dialogTitle').textContent = (id ? '수정' : '추가') + ' · ' + ({ transactions: '변동지출', fixed: '고정지출', income: '수입', cards: '계좌 예산' }[type]);
  // 새로 추가할 때는 날짜 기본값이 오늘(변동지출·수입·고정지출 공통)
  // 고정지출은 선택한 기간 안의 날짜만 저장할 수 있어서, 오늘이 기간 밖이면 기간 시작일을 넣음
  // 변동지출은 날짜 외에 모두 비워 둘 수 있음(NA) → 나중에 수정해서 채우기
  const today = todayStr(), { start: periodStart, end: periodEnd } = bounds(key());
  const defaultDate = type === 'fixed' && (today < periodStart || today > periodEnd) ? periodStart : today;
  const f = (name, label, t = 'text', v = '', { list = '', required = false, placeholder = '' } = {}) =>
    `<label>${label}<input name="${name}" type="${t}" value="${esc(v)}" ${required ? 'required' : ''} ${t === 'number' ? 'min="0" step="1"' : ''} ${list ? `list="${list}"` : ''} ${placeholder ? `placeholder="${placeholder}"` : ''}></label>`;
  const opt = { placeholder: tx ? 'NA (나중에 입력)' : '' };
  let fields = '';
  if (type === 'cards') fields = f('account', '계좌명', 'text', row.account || '', { required: true }) + f('amount', '배정 예산', 'number', row.amount ?? 0, { required: true });
  else {
    fields = f('date', '날짜', 'date', row.date || defaultDate, { required: true })
      + f('category', '구분', 'text', row.category || '', { list: 'categories', required: !tx, ...opt })
      + f('detail', '세부 내역', 'text', row.detail || '', opt)
      + f('amount', tx ? '결제 금액' : '금액', 'number', id ? (row.amount ?? '') : (tx ? '' : 0), { required: !tx, ...opt });
    if (tx) fields += f('discount', '할인 및 엔빵', 'number', row.discount || 0);
    fields += f('card', '카드 / 결제수단', 'text', row.card || '', { list: 'cardsList', ...opt });
    if (tx) fields += f('account', '계좌 구분', 'text', row.account || '', { list: 'accounts', ...opt });
    if (type === 'income') fields += f('account', '입금 계좌 (급여 외 수입·이월은 해당 계좌 예산에 추가)', 'text', row.account || '', { list: 'incomeAccounts' });
    fields += f('note', '비고', 'text', row.note || '');
  }
  const cats = type === 'cards' ? [] : [...new Set([...(type === 'transactions' && data.spendingItems ? [...itemNames(), '생활', '통신', '이벤트', '이월', '기타'] : SUGGEST[type]), ...data[type].map(t => t.category).filter(Boolean)])];
  fields += `<datalist id="categories">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist><datalist id="incomeAccounts">${[...new Set([...budgetsFor(data, key()).list.map(b => b.account), ...data.income.map(t => t.account).filter(Boolean), ...(data.budgetTransfers?.[key()] || []).flatMap(t => [t.from, t.to]), SIDE_ACCOUNT])].map(a => `<option value="${esc(a)}">`).join('')}</datalist><datalist id="accounts">${[...new Set([...budgetsFor(data, key()).list.map(b => b.account), SIDE_ACCOUNT])].map(a => `<option value="${esc(a)}">`).join('')}</datalist><datalist id="cardsList">${[...new Set(data.transactions.map(t => t.card).filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;
  $('fields').innerHTML = fields;
  $('formError').textContent = '';
  $('dialog').showModal();
}

$('form').onsubmit = e => {
  e.preventDefault();
  const { id, type } = editing, tx = type === 'transactions';
  const values = Object.fromEntries(new FormData(e.target));
  if (type === 'period') {
    const start = String(values.start || ''), end = String(values.end || ''), k = key(), nextKey = addMonths(k, 1);
    if (!isDate(start) || !isDate(end) || end < start) return void ($('formError').textContent = '시작일과 종료일을 올바른 순서로 입력해 주세요.');
    const proposed = { ...(data.periodStarts || {}), [k]: start, [nextKey]: addDays(end, 1) };
    const keys = [addMonths(k, -1), k, nextKey, addMonths(k, 2)];
    if (keys.some(q => { const b = periodRange(q, 21, proposed); return b.start > b.end; }))
      return void ($('formError').textContent = '이웃 기간의 시작일보다 앞서거나 뒤로 겹칩니다. 앞·뒤 기간 날짜도 확인해 주세요.');
    data.periodStarts = proposed;
    save(); $('dialog').close(); render(); toast('선택한 기간을 변경했어요. 전체 집계와 고정지출 날짜에 적용됩니다.');
    return;
  }
  if (type === 'transfer') {
    const from = String(values.from || '').trim(), to = String(values.to || '').trim(), amount = Number(values.amount), k = key();
    if (!from || !to || from === to) return void ($('formError').textContent = '서로 다른 보내는 계좌와 받는 계좌를 입력해 주세요.');
    if (!Number.isSafeInteger(amount) || amount <= 0) return void ($('formError').textContent = '이체 금액은 1원 이상의 정수로 입력해 주세요.');
    const entries = (data.budgetTransfers?.[k] || []).filter(t => t.id !== id);
    const base = Number(budgetsFor(data, k).list.find(b => b.account === from)?.amount || 0);
    const available = base + incomeForBudgets(monthStats(k), k).of(from)
      + entries.reduce((n, t) => n + (t.to === from ? t.amount : 0) - (t.from === from ? t.amount : 0), 0);
    if (amount > available) return void ($('formError').textContent = `${from}에서 옮길 수 있는 예산은 ${won(Math.max(0, available))}입니다. (지출 전 기준)`);
    const next = { id: id || uid(), from, to, amount };
    const proposed = [...entries, next], negative = negativeTransferAccount(k, proposed);
    if (negative) return void ($('formError').textContent = `${negative} 계좌의 다른 이체 내역 때문에 예산이 부족해집니다. 관련 이체를 먼저 조정해 주세요.`);
    data.budgetTransfers ??= {};
    data.budgetTransfers[k] = proposed;
    save(); $('dialog').close(); render(); toast(`${from} → ${to} · ${won(amount)} 이체 예산을 반영했어요.`);
    return;
  }
  if (type === 'note') {
    const text = String(values.note || '').trim();
    data.notes ??= {};
    if (text) data.notes[key()] = text; else delete data.notes[key()];
    save(); $('dialog').close(); render(); toast(text ? '특이사항을 저장했어요.' : '특이사항을 지웠어요.');
    return;
  }
  if (type === 'spending-budget') {
    const current = spendingBudgetsFor(data, key()).map, next = {}, items = [], removed = [], renamed = new Map();
    const fail = message => void ($('formError').textContent = message);
    const RESERVED = ['그 외', '기타', '이월', '적금', '데이터'];
    const amountOf = (raw, fallback) => raw == null ? fallback : raw === '' ? NaN : Number(raw);
    for (const item of spendingItems(data)) {
      const fixedName = item.name === '그 외';
      const name = fixedName ? item.name : String(values[`name:${item.id}`] ?? item.name).trim();
      if (!name) { removed.push(item.name); continue; }
      if (name !== item.name && RESERVED.includes(name)) return fail(`‘${name}’은 항목 이름으로 쓸 수 없어요.`);
      const amount = amountOf(values[`spend:${item.name}`], current[item.name]);
      if (!Number.isSafeInteger(amount) || amount < 0) return fail('예산은 0원 이상의 정수로 입력해 주세요.');
      if (name !== item.name) renamed.set(item.name, name);
      items.push({ ...item, name, match: [...new Set([...item.match, item.name, name])] });
      next[name] = amount;
    }
    for (const n of [1, 2]) {
      const name = String(values[`newName${n}`] ?? '').trim(), amount = Number(values[`newAmount${n}`] || 0);
      if (!name) continue;
      if (RESERVED.includes(name)) return fail(`‘${name}’은 항목 이름으로 쓸 수 없어요.`);
      if (!Number.isSafeInteger(amount) || amount < 0) return fail('예산은 0원 이상의 정수로 입력해 주세요.');
      // '그 외'는 항상 맨 아래
      items.splice(items.length - 1, 0, { id: uid(), name, match: [name], budget: 0 });
      next[name] = amount;
    }
    if (new Set(items.map(i => i.name)).size !== items.length) return fail('항목 이름이 서로 겹쳐요.');
    const changed = removed.length || renamed.size || items.length !== spendingItems(data).length;
    if (removed.length && !confirm(`‘${removed.join(', ')}’ 항목을 삭제할까요? 거래 기록은 지워지지 않아요.`)) return;
    data.spendingBudgets ??= {};
    if (changed) {
      // 다른 기간에 저장해 둔 예산도 새 이름으로 옮김
      for (const [period, saved] of Object.entries(data.spendingBudgets)) {
        const moved = {};
        for (const [name, amount] of Object.entries(saved)) if (!removed.includes(name)) moved[renamed.get(name) || name] = amount;
        data.spendingBudgets[period] = moved;
      }
      data.spendingItems = items;
      spendingFilter = SPENDING_FILTER_DEFAULT();
    }
    data.spendingBudgets[key()] = next;
    save(); $('dialog').close(); render(); toast('변동지출 예산을 저장했어요. 다음 기간에도 이어서 적용돼요.');
    return;
  }
  if (type === 'side-move') {
    const next = {}, sideIn = incomeForBudgets(monthStats(key()), key()).sideIn;
    if (Object.values(values).some(v => v !== '' && (!Number.isFinite(+v) || +v < 0))) return void ($('formError').textContent = '옮길 금액은 0 이상의 숫자로 입력해 주세요.');
    for (const [k, v] of Object.entries(values)) if (k.startsWith('mv:') && +v > 0) next[k.slice(3)] = Math.round(+v);
    const total = Object.values(next).reduce((a, v) => a + v, 0);
    if (total > sideIn) return void ($('formError').textContent = `옮길 금액 합계(${won(total)})가 이 달 출장비·부수입(${won(sideIn)})보다 많아요.`);
    data.sideMoves ??= {};
    if (total) data.sideMoves[key()] = next; else delete data.sideMoves[key()];
    save(); $('dialog').close(); render(); toast(total ? `부수입 ${won(total)}을 옮겼어요.` : '옮긴 금액을 모두 되돌렸어요.');
    return;
  }
  for (const k of ['category', 'account', 'detail', 'card', 'note']) if (k in values) values[k] = values[k].trim();
  if (values.card) values.card = cardName(values.card);
  if ('amount' in values) values.amount = values.amount === '' ? (tx ? null : 0) : +values.amount;
  if ('discount' in values) values.discount = values.discount === '' ? 0 : +values.discount;
  if (type === 'cards' && !values.account) return void ($('formError').textContent = '계좌명은 공백일 수 없습니다.');
  if (!tx && type !== 'cards' && !values.category) return void ($('formError').textContent = '구분은 공백일 수 없습니다.');
  if (values.amount != null && values.discount > values.amount) return void ($('formError').textContent = '할인 및 엔빵은 결제 금액을 초과할 수 없습니다.');
  if (type === 'fixed' && (values.date < bounds(key()).start || values.date > bounds(key()).end))
    return void ($('formError').textContent = `고정지출 날짜는 선택한 기간(${range(key())}) 안으로 설정해 주세요.`);
  if (type === 'cards') {
    const arr = ownBudgets();
    if (arr.some(b => b.account === values.account && b.id !== id)) return void ($('formError').textContent = '같은 계좌의 예산이 이미 있습니다.');
    const index = arr.findIndex(x => x.id === id);
    if (index >= 0) arr[index] = { ...arr[index], ...values }; else arr.push({ ...values, id: uid() });
  } else {
    if (type === 'fixed') ownFixedMonth();
    const arr = data[type], index = arr.findIndex(x => x.id === id);
    if (index >= 0) arr[index] = { ...arr[index], ...values, dateInferred: false };
    else arr.push({ ...values, id: uid() });
  }
  save();
  $('dialog').close();
  render();
  toast(tx && incomplete(values) ? '저장했어요. 비어 있는 칸은 NA로 남겨 두었어요.' : '저장했습니다.');
};

$('close').onclick = () => $('dialog').close();
$('add').onclick = () => openForm();
$('nav').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; search = ''; filter = ''; extra = noExtra(); render(); } };
$('content').onclick = e => {
  const seg = e.target.closest('[data-seg]');
  if (seg) {
    const [k, ...c] = seg.dataset.seg.split('|'), cat = c.join('|');
    selSeg = selSeg && selSeg.k === k && selSeg.c === cat ? null : { k, c: cat };
    return render();
  }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.action === 'seg-close') { selSeg = null; render(); }
  if (b.dataset.action === 'note') openForm(null, 'note');
  if (b.dataset.mode) { mode = b.dataset.mode; render(); }
  if (b.dataset.edit) openForm(b.dataset.edit);
  if (b.dataset.delete && confirm('이 내역을 삭제할까요?')) {
    let arr;
    if (tab === 'cards') arr = ownBudgets();
    else { if (tab === 'fixed') ownFixedMonth(); arr = data[tab]; }
    const index = arr.findIndex(x => x.id === b.dataset.delete);
    if (index >= 0) arr.splice(index, 1);
    save();
    render();
  }
  if (b.dataset.action === 'show-na') { filter = NA_FILTER; render(); }
  if (b.dataset.action === 'spending-budget') openSpendingBudgetForm();
  if (b.dataset.action === 'spending-reset') { spendingFilter = SPENDING_FILTER_DEFAULT(); render(); }
  if (b.dataset.action === 'spending-expand') { for (const c of itemNames()) spendingExpanded.add(`${key()}:${c}`); render(); }
  if (b.dataset.action === 'spending-collapse') { for (const c of itemNames()) spendingExpanded.delete(`${key()}:${c}`); render(); }
  if (b.dataset.spendingEdit) openForm(b.dataset.spendingEdit, 'transactions');
  if (b.dataset.spendingAdd) openForm(null, 'transactions', { category: spendingSourceCategory[b.dataset.spendingAdd] || b.dataset.spendingAdd });
  if (b.dataset.action === 'side-move') openForm(null, 'side-move');
  if (b.dataset.action === 'transfer-new') openTransferForm(null, b.dataset.from || '');
  if (b.dataset.transferEdit) openTransferForm(b.dataset.transferEdit);
  if (b.dataset.transferDelete && confirm('이 계좌 간 이체 기록을 삭제할까요?')) {
    const proposed = (data.budgetTransfers?.[key()] || []).filter(t => t.id !== b.dataset.transferDelete);
    const negative = negativeTransferAccount(key(), proposed);
    if (negative) toast(`${negative} 계좌의 다른 이체 기록에 필요한 금액이 부족해요. 관련 이체를 먼저 수정해 주세요.`);
    else { data.budgetTransfers[key()] = proposed; save(); render(); toast('계좌 간 이체 기록을 삭제했어요.'); }
  }
  if (b.dataset.addBudget) openForm(null, 'cards', { account: b.dataset.addBudget });
  if (b.dataset.action === 'copy-budgets') {
    const from = laterBudgetMonth();
    if (from) { data.budgets[key()] = JSON.parse(JSON.stringify(data.budgets[from])); save(); render(); toast(`${monthLabel(from)} 예산을 가져왔어요. 이 달에서 고치면 이 달부터 적용돼요.`); }
  }
  if (b.dataset.action === 'import-rows') window.ChagogImport?.open(tab);
  if (b.dataset.action === 'export-month') exportMonth();
  if (b.dataset.action === 'reset-filters') { search = ''; filter = ''; extra = noExtra(); render(); }
  if (b.dataset.action === 'import') $('file').click();
};
// 검색 중에 화면 전체를 다시 그리면 입력창이 새로 만들어져 한글 조합이 끊긴다(ㅅㅣㄱㅂㅣ).
// 그래서 입력창은 건드리지 않고 결과 부분만 바꾼다.
function refreshResults(selectors) {
  if (!document.createElement) return render(); // 화면이 없는 테스트 환경
  const next = document.createElement('template');
  const s = monthStats(key());
  next.innerHTML = tab === 'details' ? renderDetails(s) : renderList(s, navs.find(n => n[0] === tab));
  for (const selector of selectors) {
    const from = next.content.querySelector(selector), to = $('content').querySelector(selector);
    if (from && to) to.innerHTML = from.innerHTML;
  }
}
$('content').oninput = e => {
  if (e.target.id === 'search') {
    search = e.target.value;
    refreshResults(['.cards', '.ledger-table tbody', '.panel-head p']);
    const reset = $('content').querySelector('[data-action="reset-filters"]');
    if (reset) reset.hidden = !(extraActive() || filter || search);
  }
  if (e.target.id === 'spendingSearch') {
    spendingFilter.query = e.target.value;
    refreshResults(['.spending-list', '.spending-breakdown .panel-head p']);
  }
};
$('content').onchange = e => {
  if (e.target.id === 'filter') { filter = e.target.value; render(); }
  if (e.target.id === 'spendingCategoryFilter') { spendingFilter.category = e.target.value; render(); }
  if (e.target.id === 'spendingStatusFilter') { spendingFilter.status = e.target.value; render(); }
  if (e.target.id === 'spendingSort') { spendingFilter.sort = e.target.value; render(); }
  const field = e.target.dataset.extra;
  if (field) { extra[field] = e.target.value; render(); $('content').querySelector(`[data-extra="${field}"]`)?.focus(); }
};
$('content').addEventListener('toggle', e => {
  const target = e.target;
  if (!target?.matches?.('details[data-spending-group]')) return;
  if (target.open) spendingExpanded.add(target.dataset.spendingGroup);
  else spendingExpanded.delete(target.dataset.spendingGroup);
}, true);
$('month').onchange = () => { if (!/^\d{4}-\d{2}$/.test(key())) $('month').value = nowKey(); extra.from = extra.to = ''; render(); };
$('basis').onchange = () => { data.cycleDay = day(); $('month').value = nowKey(); save(); render(); };
$('editPeriod').onclick = () => openPeriodForm();
$('fields').addEventListener('click', e => {
  if (e.target.id !== 'resetPeriod' || !confirm('이 기간의 시작·종료를 기본 날짜로 되돌릴까요? 앞·뒤 기간 경계도 변경될 수 있습니다.')) return;
  const next = addMonths(key(), 1);
  const proposed = { ...(data.periodStarts || {}) };
  delete proposed[key()]; delete proposed[next];
  const keys = [addMonths(key(), -1), key(), next, addMonths(key(), 2)];
  if (keys.some(k => { const b = periodRange(k, 21, proposed); return b.start > b.end; }))
    return void ($('formError').textContent = '이웃 기간의 사용자 지정 날짜와 충돌합니다. 앞·뒤 기간을 먼저 조정해 주세요.');
  data.periodStarts = proposed;
  save(); $('dialog').close(); render(); toast('자동 날짜 기준으로 되돌렸어요.');
});
for (const [id, offset] of [['prev', -1], ['next', 1]]) $(id).onclick = () => {
  const [y, m] = key().split('-').map(Number), d = new Date(y, m - 1 + offset, 1);
  $('month').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  extra.from = extra.to = '';
  render();
};
$('backup').onclick = () => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `차곡-backup-${todayStr()}.json`; a.click(); URL.revokeObjectURL(url);
  toast('백업을 다운로드했습니다.');
};
$('restore').onclick = () => $('file').click();

// ---------- 월별 지출 내역 엑셀 다운로드 ----------
/** 선택한 달(집계 기간)의 변동지출·고정지출·요약을 표 데이터로 만든다. */
function monthExportRows(k = key()) {
  const s = monthStats(k), { start, end } = bounds(k);
  const byDate = (a, b) => a.date.localeCompare(b.date);
  const amt = v => (v == null || v === '' ? '' : Number(v));
  const tx = [['날짜', '구분', '지출 내역', '결제 금액', '할인 및 엔빵', '실지출', '카드', '계좌', '비고'],
    ...[...s.tx].sort(byDate).map(t => [t.date, t.category || '', t.detail || '', amt(t.amount), Number(t.discount || 0),
      t.amount == null ? '' : net(t), t.card || '', t.account || '', t.note || '']),
    ['합계', '', `${s.tx.length}건`, sum(s.tx, t => Number(t.amount || 0)), sum(s.tx, t => Number(t.discount || 0)), sum(s.tx), '', '', '']];
  const fixed = [['날짜', '구분', '내역', '금액', '결제수단', '비고'],
    ...[...s.fixed].sort(byDate).map(t => [t.date, t.category || '', t.detail || '', amt(t.amount), t.card || '', t.note || '']),
    ['합계', '', `${s.fixed.length}건`, sum(s.fixed), '', '']];
  const summary = [['차곡 · 월별 지출 내역'], ['가계부 월', monthLabel(k)], ['집계 기간', `${start} ~ ${end}`], [],
    ['항목', '금액'], ['변동지출 (실지출)', s.variable], ['고정지출', s.fixedTotal], ['지출 합계', s.variable + s.fixedTotal], ['수입', s.incomeTotal],
    [], ['변동지출 분류', '실지출', '건수'],
    ...groups(s.tx).map(([c, n]) => [c, n, s.tx.filter(t => (t.category || 'NA') === c).length])];
  return { tx, fixed, summary };
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function exportMonth() {
  const k = key(), rows = monthExportRows(k), base = `차곡-지출내역-${k.slice(0, 4)}년${Number(k.slice(5))}월`;
  try {
    const XLSX = await window.ChagogImport.loadXLSX();
    const sheet = (aoa, widths, moneyCols) => {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = widths.map(wch => ({ wch }));
      for (let r = 0; r < aoa.length; r++) for (const c of moneyCols) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = '#,##0';
      }
      return ws;
    };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet(rows.summary, [20, 24, 8], [1]), '요약');
    XLSX.utils.book_append_sheet(wb, sheet(rows.tx, [12, 10, 22, 12, 12, 12, 10, 10, 24], [3, 4, 5]), '변동지출');
    XLSX.utils.book_append_sheet(wb, sheet(rows.fixed, [12, 10, 22, 12, 12, 24], [3]), '고정지출');
    XLSX.writeFile(wb, `${base}.xlsx`);
    toast(`${monthLabel(k)} 지출 내역을 엑셀로 내려받았어요.`);
  } catch (err) {
    // 엑셀 도구를 못 불러오면(인터넷 끊김 등) 엑셀에서 열리는 CSV로 대신 내려받음
    console.error(err);
    const csvCell = v => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const lines = [...rows.summary, [], ['[변동지출]'], ...rows.tx, [], ['[고정지출]'], ...rows.fixed].map(r => r.map(csvCell).join(','));
    downloadBlob(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
    toast('엑셀 도구를 불러오지 못해 CSV(엑셀에서 열림)로 내려받았어요.');
  }
}
$('exportMonth').onclick = exportMonth;

function validate(d) {
  if (d.version !== 1 || ![1, 21].includes(d.cycleDay) || !d.budgets || typeof d.budgets !== 'object' || Array.isArray(d.budgets) || !d.categoryBudgets || typeof d.categoryBudgets !== 'object') throw Error('지원하지 않는 백업 형식입니다.');
  const dateOK = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
  for (const k of ['transactions', 'fixed', 'income']) {
    if (!Array.isArray(d[k])) throw Error('거래 목록이 없습니다.');
    const ids = new Set();
    for (const t of d[k]) {
      // 변동지출은 금액을 비워 둘 수 있음(NA = null)
      const amountOK = Number.isFinite(t.amount) && t.amount >= 0 || (k === 'transactions' && t.amount === null);
      const discountOK = t.discount == null || (Number.isFinite(t.discount) && t.discount >= 0 && (t.amount === null || t.discount <= t.amount));
      if (typeof t.id !== 'string' || ids.has(t.id) || !dateOK(t.date) || typeof t.category !== 'string' || !amountOK || !discountOK) throw Error('날짜, 금액 또는 ID가 잘못된 거래가 있습니다.');
      ids.add(t.id);
      for (const f of ['detail', 'card', 'note', 'account']) if (t[f] != null && typeof t[f] !== 'string') throw Error('문자 필드 형식이 잘못되었습니다.');
      delete t.reimburse;   // 예전 버전의 '환급 예정' 표시는 더 이상 쓰지 않음
      if (t.card) t.card = cardName(t.card);   // 올윈·올인 → 올원
    }
  }
  for (const [k, rows] of Object.entries(d.budgets)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || !Array.isArray(rows)) throw Error('예산 형식 오류');
    const names = new Set();
    for (const b of rows) {
      if (typeof b.id !== 'string' || typeof b.account !== 'string' || names.has(b.account) || !Number.isFinite(b.amount) || b.amount < 0) throw Error('계좌 예산 오류');
      names.add(b.account);
    }
  }
  for (const [k, rows] of Object.entries(d.categoryBudgets)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || !rows || typeof rows !== 'object' || Object.values(rows).some(v => !Number.isFinite(v) || v < 0)) throw Error('분류 예산 오류');
  }
  if (d.spendingBudgets == null) d.spendingBudgets = {};
  if (!d.spendingBudgets || typeof d.spendingBudgets !== 'object' || Array.isArray(d.spendingBudgets)) throw Error('변동지출 예산 형식 오류');
  for (const [k, budget] of Object.entries(d.spendingBudgets)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || !budget || typeof budget !== 'object' || Array.isArray(budget)
      || Object.values(budget).some(v => !Number.isSafeInteger(v) || v < 0)) throw Error('변동지출 예산 금액 오류');
  }
  if (d.spendingItems != null && (!Array.isArray(d.spendingItems) || d.spendingItems.some(i => !i || typeof i.id !== 'string'
    || typeof i.name !== 'string' || !i.name.trim() || !Array.isArray(i.match) || !Number.isSafeInteger(i.budget) || i.budget < 0))) throw Error('세부 지출 항목 형식 오류');
  if (d.notes == null) d.notes = {};
  if (typeof d.notes !== 'object' || Array.isArray(d.notes) || Object.entries(d.notes).some(([k, v]) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || typeof v !== 'string' || v.length > 3000)) throw Error('월별 메모 형식 오류');
  if (d.sideMoves != null && (typeof d.sideMoves !== 'object' || Array.isArray(d.sideMoves) || Object.entries(d.sideMoves).some(([k, v]) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || !v || typeof v !== 'object' || Array.isArray(v) || Object.values(v).some(n => !Number.isFinite(n) || n < 0)))) throw Error('부수입 옮기기 형식 오류');
  if (d.periodStarts == null) d.periodStarts = {};
  if (!d.periodStarts || typeof d.periodStarts !== 'object' || Array.isArray(d.periodStarts)
    || Object.entries(d.periodStarts).some(([k, v]) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || !isDate(v))) throw Error('가계부 기간 설정 오류');
  for (const k of Object.keys(d.periodStarts)) {
    for (const m of [addMonths(k, -1), k, addMonths(k, 1)]) {
      const { start, end } = periodRange(m, 21, d.periodStarts);
      if (start > end) throw Error('가계부 기간이 겹치거나 역전되어 있습니다.');
    }
  }
  if (d.budgetTransfers == null) d.budgetTransfers = {};
  if (!d.budgetTransfers || typeof d.budgetTransfers !== 'object' || Array.isArray(d.budgetTransfers)) throw Error('계좌 이체 내역 오류');
  for (const [k, rows] of Object.entries(d.budgetTransfers)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || !Array.isArray(rows)) throw Error('계좌 이체 기간 오류');
    const ids = new Set();
    for (const t of rows) {
      if (!t || typeof t.id !== 'string' || ids.has(t.id) || typeof t.from !== 'string' || !t.from.trim()
        || typeof t.to !== 'string' || !t.to.trim() || t.from === t.to
        || !Number.isSafeInteger(t.amount) || t.amount <= 0) throw Error('계좌 이체 금액 또는 계좌 형식 오류');
      ids.add(t.id);
    }
  }
  if (d.fixedMonths == null) d.fixedMonths = {};
  if (typeof d.fixedMonths !== 'object' || Array.isArray(d.fixedMonths) || Object.entries(d.fixedMonths).some(([k, v]) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(k) || typeof v !== 'boolean')) throw Error('고정지출 월 정보 오류');
  return d;
}
$('file').onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    let text = await f.text();
    // 전체 백업(HTML) 파일이면 안에 담긴 원본 데이터를 꺼낸다
    if (/\.html?$/i.test(f.name || '')) text = text.match(/<script type="application\/json" id="chagog-data">([\s\S]*?)<\/script>/)?.[1] || '';
    const d = validate(JSON.parse(text));
    if ((data.transactions.length || data.fixed.length || data.income.length) && !confirm('현재 데이터를 백업 파일 내용으로 교체할까요? 먼저 데이터 백업을 권장합니다.')) return;
    data = d;
    $('basis').value = data.cycleDay;
    save();
    render();
    toast('백업 파일의 기록을 불러왔습니다.');
  } catch (err) { alert('불러오기 실패: ' + err.message); } finally { e.target.value = ''; }
};
render();

window.LedgerApp = {
  empty: blank,
  snapshot: () => JSON.parse(JSON.stringify(data)),
  replace: d => { data = validate(d); $('basis').value = data.cycleDay; render(); },
  // 엑셀 가져오기(importer.js)용
  context: () => ({ key: key(), day: day(), start: bounds(key()).start, end: bounds(key()).end }),
  existing: type => JSON.parse(JSON.stringify(data[type] || [])),
  // 월별 엑셀 다운로드에 들어가는 표 데이터(테스트·확인용)
  exportRows: k => monthExportRows(k),
  importRows(type, rows) {
    const next = JSON.parse(JSON.stringify(data));
    next[type].push(...rows.map(r => ({ ...r, id: uid() })));
    data = validate(next);   // 형식이 맞는지 한 번 더 확인한 뒤 반영
    save();
    render();
    const months = [...new Set(rows.map(r => period(r.date, day(), data.periodStarts)))].sort();
    toast(`${rows.length}건을 가져왔어요${months.length ? ` (${months.map(monthLabel).join(', ')})` : ''}.`);
  },
};
