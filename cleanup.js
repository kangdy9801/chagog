// 차곡 · 연간 정리: 전체 백업(엑셀·HTML·JSON) 내려받기 → 확인 → 전체 삭제
(() => {
  const el = id => document.getElementById(id);
  const safe = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const show = v => safe(typeof v === 'number' ? v.toLocaleString('ko-KR') : v);
  const FORMATS = ['Xlsx', 'Html', 'Json'];
  let backedUp = null; // 백업 파일에 담긴 데이터. 이후 내용이 바뀌면 다시 백업해야 삭제 가능
  const done = new Set(); // 내려받은 형식. 세 가지를 모두 받아야 삭제 가능

  const grid = (title, rows) => rows.length
    ? `<h3>${safe(title)}</h3><table>${rows.map(r => `<tr>${r.map(v => `<td>${show(v)}</td>`).join('')}</tr>`).join('')}</table>` : '';

  /** 기록이 있는 첫 달부터 이번 달(또는 마지막 기록)까지 */
  function monthKeys(data) {
    const keys = [...data.transactions, ...data.fixed, ...data.income]
      .map(t => Ledger.period(t.date, data.cycleDay, data.periodStarts));
    for (const name of ['budgets', 'categoryBudgets', 'spendingBudgets', 'notes', 'budgetTransfers', 'sideMoves'])
      keys.push(...Object.keys(data[name] || {}));
    if (!keys.length) return [];
    keys.sort();
    const now = Ledger.period(todayStr(), data.cycleDay, data.periodStarts);
    const last = keys[keys.length - 1] > now ? keys[keys.length - 1] : now;
    const all = [];
    for (let k = keys[0]; k <= last; k = Ledger.addMonths(k, 1)) all.push(k);
    return all;
  }

  function buildBackup(data) {
    const months = monthKeys(data).map(k => {
      // 자동 적용된 고정지출까지 화면에 보이는 그대로 담는다
      const rows = window.LedgerApp.exportRows(k), { start, end } = Ledger.periodRange(k, data.cycleDay, data.periodStarts);
      const income = data.income.filter(t => t.date >= start && t.date <= end)
        .map(t => [t.date, t.category, t.detail, t.amount, t.card, t.account, t.note]);
      const pairs = object => Object.entries(object || {});
      return `<details><summary>${safe(k)} (${start} ~ ${end})</summary>`
        + grid('요약', rows.summary.slice(4).filter(r => r.length))
        + grid('변동지출', rows.tx) + grid('고정지출', rows.fixed)
        + grid('수입', income.length ? [['날짜', '구분', '내역', '금액', '입금 수단', '계좌', '비고'], ...income] : [])
        + grid('계좌 예산', (data.budgets[k] || []).map(b => [b.account, b.amount]))
        + grid('계좌 간 이체', (data.budgetTransfers?.[k] || []).map(t => [t.from, t.to, t.amount]))
        + grid('부수입 옮기기', pairs(data.sideMoves?.[k]))
        + grid('세부 지출 예산', pairs(data.spendingBudgets?.[k]))
        + grid('메모', data.notes?.[k] ? [[data.notes[k]]] : [])
        + '</details>';
    }).join('');
    const raw = JSON.stringify(data).replace(/</g, '\\u003c');
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>차곡 전체 백업 ${todayStr()}</title>`
      + '<style>body{font:14px sans-serif;margin:24px}summary{font-size:17px;font-weight:700;padding:8px 0;cursor:pointer}table{border-collapse:collapse;margin-bottom:12px}td{border:1px solid #ddd;padding:4px 8px}</style></head>'
      + `<body><h1>차곡 전체 백업 · ${todayStr()}</h1><p>월 제목을 누르면 내역이 열립니다. 이 파일은 암호화되어 있지 않으니 안전한 곳에 보관하세요.</p>${months}`
      + `<script type="application/json" id="chagog-data">${raw}</script></body></html>`;
  }

  /** 엑셀: 모든 달의 기록을 종류별 시트 하나씩에 모은다 */
  function buildSheets(data) {
    const tx = [['가계부 월', '날짜', '구분', '지출 내역', '결제 금액', '할인 및 엔빵', '실지출', '카드', '계좌', '비고']];
    const fixed = [['가계부 월', '날짜', '구분', '내역', '금액', '결제수단', '비고']];
    const income = [['가계부 월', '날짜', '구분', '내역', '금액', '입금 수단', '계좌', '비고']];
    const etc = [['가계부 월', '종류', '항목', '값']];
    for (const k of monthKeys(data)) {
      // 제목 줄과 합계 줄은 빼고 담는다. 고정지출은 자동 적용분까지 포함
      const rows = window.LedgerApp.exportRows(k), { start, end } = Ledger.periodRange(k, data.cycleDay, data.periodStarts);
      tx.push(...rows.tx.slice(1, -1).map(r => [k, ...r]));
      fixed.push(...rows.fixed.slice(1, -1).map(r => [k, ...r]));
      income.push(...data.income.filter(t => t.date >= start && t.date <= end)
        .map(t => [k, t.date, t.category, t.detail || '', t.amount, t.card || '', t.account || '', t.note || '']));
      const add = (type, pairs) => etc.push(...pairs.map(([name, value]) => [k, type, name, value]));
      add('계좌 예산', (data.budgets[k] || []).map(b => [b.account, b.amount]));
      add('계좌 간 이체', (data.budgetTransfers?.[k] || []).map(t => [`${t.from} → ${t.to}`, t.amount]));
      add('부수입 옮기기', Object.entries(data.sideMoves?.[k] || {}));
      add('세부 지출 예산', Object.entries(data.spendingBudgets?.[k] || {}));
      add('이전 분류 예산', Object.entries(data.categoryBudgets?.[k] || {}));
      if (data.notes?.[k]) add('메모', [['', data.notes[k]]]);
      if (data.periodStarts?.[k]) add('기간 설정', [['시작일', data.periodStarts[k]]]);
    }
    return { 변동지출: tx, 고정지출: fixed, 수입: income, '예산·메모': etc };
  }

  async function downloadExcel(data) {
    const XLSX = await window.ChagogImport.loadXLSX(), wb = XLSX.utils.book_new();
    for (const [name, rows] of Object.entries(buildSheets(data))) {
      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = rows[0].map(() => ({ wch: 16 }));
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    XLSX.writeFile(wb, `차곡-전체백업-${todayStr()}.xlsx`);
  }

  const count = d => `현재 기록: 변동지출 ${d.transactions.length}건 · 고정지출 ${d.fixed.length}건 · 수입 ${d.income.length}건`;
  const say = text => { el('cleanupMessage').textContent = text; };
  const allowDelete = () => { el('cleanupRun').disabled = done.size < FORMATS.length || el('cleanupWord').value.trim() !== '삭제'; };
  function reset() {
    backedUp = null; done.clear();
    el('cleanupWord').value = ''; el('cleanupWord').disabled = true; allowDelete();
  }

  el('openCleanup').onclick = () => {
    reset(); say('');
    el('cleanupCount').textContent = count(window.LedgerApp.snapshot());
    el('cleanupDialog').showModal();
  };
  el('cleanupClose').onclick = () => el('cleanupDialog').close();
  el('cleanupWord').oninput = allowDelete;
  const DOWNLOADS = {
    Xlsx: downloadExcel,
    Html: data => downloadBlob(new Blob([buildBackup(data)], { type: 'text/html;charset=utf-8' }), `차곡-전체백업-${todayStr()}.html`),
    Json: data => downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `차곡-전체백업-${todayStr()}.json`),
  };
  for (const format of FORMATS) el(`backup${format}`).onclick = async () => {
    await window.ChagogSync.poll(); // 다른 기기에서 저장한 내용 먼저 반영
    const data = window.LedgerApp.snapshot(), text = JSON.stringify(data);
    if (backedUp && backedUp !== text) reset(); // 내용이 바뀌었으면 세 파일 모두 다시 받기
    try { await DOWNLOADS[format](data); }
    catch (error) { console.error(error); return say(`${format} 파일을 만들지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.`); }
    backedUp = text;
    done.add(format);
    el('cleanupWord').disabled = done.size < FORMATS.length;
    allowDelete();
    say(`${done.size}/${FORMATS.length} 내려받았어요.${done.size === FORMATS.length ? ' 파일이 열리는지 꼭 확인하세요.' : ''}`);
  };
  el('cleanupRun').onclick = async () => {
    el('cleanupRun').disabled = true;
    await window.ChagogSync.poll();
    const state = window.ChagogSync.state();
    if (!state.ready || state.dirty || state.conflict) return say('저장 상태를 먼저 확인해 주세요. 아무것도 지우지 않았어요.');
    if (JSON.stringify(window.LedgerApp.snapshot()) !== backedUp) { reset(); return say('백업 이후 내용이 바뀌었어요. 백업을 다시 받아 주세요.'); }
    const { cycleDay, spendingItems } = JSON.parse(backedUp); // 화면 설정과 세부 지출 항목 이름은 유지
    window.LedgerApp.replace({ ...window.LedgerApp.empty(), cycleDay, ...(spendingItems && { spendingItems }) });
    window.CloudLedger.save();
    say('삭제 내용을 저장하는 중…');
    await window.ChagogSync.flush();
    const after = window.ChagogSync.state();
    reset();
    el('cleanupCount').textContent = count(window.LedgerApp.snapshot());
    say(after.dirty || after.conflict ? '저장에 실패했어요. 창을 닫고 ‘저장 재시도’를 눌러 주세요. 백업 파일은 보관하세요.' : '전체 삭제를 저장했어요.');
  };
  window.ChagogCleanup = { buildBackup, buildSheets };
})();
