// 셀프 AP 체크리스트 — 모든 AP 숫자와 규칙은 criteria.json에서만 읽는다.
(function () {
  'use strict';

  let criteria = null;
  // 필수 행사: { [id]: 출결 옵션 id }, 선택·감점: { [id]: true }
  let state = {};
  let storageKey = '';
  // 시연 모드(?demo): criteria.json의 예시 기록을 띄우고, 브라우저에 저장하지 않는다.
  const isDemo = new URLSearchParams(location.search).has('demo');

  const $ = (id) => document.getElementById(id);
  const r1 = (n) => Math.round(n * 10) / 10; // 0.3·0.5 같은 소수 오차 방지
  const fmt = (n) => String(r1(n));
  const today = new Date().toISOString().slice(0, 10);

  const optionsFor = (a) => criteria.attendanceRules[a.rule] || [];
  const optionOf = (a) => optionsFor(a).find((o) => o.id === state[a.id]);

  // ---------- 저장 ----------
  function loadState() {
    if (isDemo) return sanitize((criteria.demo && criteria.demo.state) || {});
    try {
      return sanitize(JSON.parse(localStorage.getItem(storageKey) || '{}'));
    } catch (e) {
      return {};
    }
  }

  // 기준 파일에 없는 id나 잘못된 값은 버린다.
  function sanitize(parsed) {
    const valid = {};
    for (const a of criteria.activities) {
      const v = parsed[a.id];
      if (a.type === 'required') {
        if (optionsFor(a).some((o) => o.id === v)) valid[a.id] = v;
      } else if (v === true) {
        valid[a.id] = true;
      }
    }
    return valid;
  }

  function saveState() {
    if (isDemo) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch (e) {
      /* 저장 불가(사생활 보호 모드 등) — 화면 동작은 유지 */
    }
  }

  // ---------- 계산 ----------
  function compute() {
    const cap = Number(criteria.branchEventCap) || Infinity;
    const c = criteria.completion;
    let requiredAP = 0;
    let otherAP = 0;
    let branchRaw = 0;
    let penalty = 0;
    let outcount = 0;
    let absences = 0;
    let excuses = 0;
    let classExcuses = 0;

    for (const a of criteria.activities) {
      if (a.type === 'required') {
        const o = optionOf(a);
        if (!o) continue;
        requiredAP += o.ap;
        outcount += o.oc;
        if (o.absent) absences += 1;
        if (o.excuse === 'general') excuses += 1;
        if (o.excuse === 'class') classExcuses += 1;
      } else if (state[a.id]) {
        if (a.type === 'penalty') penalty += a.ap;
        else if (a.branchEvent) branchRaw += a.ap;
        else otherAP += a.ap;
      }
    }

    const branchAP = Math.min(branchRaw, cap);
    const earnedAP = r1(requiredAP + otherAP + branchAP - penalty);
    outcount = r1(outcount);
    const finalAP = r1(earnedAP - outcount);

    const anyOf = c.requiredAnyOf || [];
    const anyOfNames = anyOf
      .map((id) => (criteria.activities.find((a) => a.id === id) || { name: id }).name.replace(/ 참여$/, ''))
      .join(' 또는 ');

    const apMet = finalAP >= c.minFinalAP;
    const anyOfMet = anyOf.some((id) => state[id]);
    const conditions = [
      { name: `최종 AP ${c.minFinalAP} 이상`, met: apMet, detail: apMet ? `${fmt(finalAP)}점` : `${fmt(c.minFinalAP - finalAP)}점 부족` },
      { name: `OUTCOUNT ${c.maxOutcount} 이하`, met: outcount <= c.maxOutcount, detail: `현재 ${fmt(outcount)}` },
      { name: `필수 행사 불참 ${c.maxRequiredAbsences}회 이하`, met: absences <= c.maxRequiredAbsences, detail: `현재 ${absences}회` },
    ];
    if (anyOf.length) {
      conditions.push({ name: `${anyOfNames}`, met: anyOfMet, detail: anyOfMet ? '참여' : '미참여' });
    }

    const warnings = [];
    if (outcount <= c.maxOutcount && outcount > c.maxOutcount - 1) {
      warnings.push(`OUTCOUNT가 한도(${c.maxOutcount})까지 ${fmt(c.maxOutcount - outcount)}점 남았습니다.`);
    }
    if (absences === c.maxRequiredAbsences) {
      warnings.push(`필수 행사를 한 번 더 불참하면 수료할 수 없습니다.`);
    }
    if (excuses > c.maxExcuses) {
      warnings.push(`사유서는 ${c.maxExcuses}회까지만 인정됩니다. 초과분은 무단 결석으로 처리될 수 있습니다.`);
    }
    if (classExcuses > c.maxClassExcuses) {
      warnings.push(`L.O.O.C 수업 사유서는 ${c.maxClassExcuses}회까지만 인정됩니다.`);
    }

    return { earnedAP, finalAP, branchRaw, branchAP, cap, penalty, outcount, absences, conditions, warnings };
  }

  // ---------- 렌더: 요약 ----------
  const RING_LEN = 2 * Math.PI * 52; // index.html의 원 반지름 52

  function renderSummary() {
    const r = compute();
    const c = criteria.completion;
    const pct = Math.max(0, Math.min(100, (r.finalAP / c.minFinalAP) * 100));
    const done = r.finalAP >= c.minFinalAP;

    // 원형 게이지
    $('ap-final').textContent = fmt(r.finalAP);
    $('ap-final').classList.toggle('done', done);
    $('ap-min').textContent = c.minFinalAP;
    const ring = $('ring-fill');
    ring.style.strokeDasharray = RING_LEN;
    ring.style.strokeDashoffset = RING_LEN * (1 - pct / 100);
    ring.classList.toggle('done', done);

    const remain = r1(c.minFinalAP - r.finalAP);
    $('ap-sub').textContent = `획득 ${fmt(r.earnedAP)} − OUTCOUNT ${fmt(r.outcount)}` +
      (remain > 0 ? ` · ${fmt(remain)}점 남음` : ' · 기준 달성');
    $('ap-branch').textContent = `지부 가산 ${fmt(r.branchAP)}/${r.cap}` +
      (r.branchRaw > r.cap ? ` (초과 ${fmt(r.branchRaw - r.cap)} 제외)` : '') +
      (r.penalty > 0 ? ` · 지부 감점 −${fmt(r.penalty)}` : '');

    // 숫자 3칸
    $('outcount').textContent = fmt(r.outcount);
    $('outcount-limit').textContent = `/${c.maxOutcount}`;
    setLevel($('outcount-box'), r.outcount > c.maxOutcount ? 'danger' : r.outcount > c.maxOutcount - 1 ? 'warn' : '');
    $('absences').textContent = r.absences;
    $('absences-limit').textContent = `/${c.maxRequiredAbsences}`;
    setLevel($('absences-box'), r.absences > c.maxRequiredAbsences ? 'danger' : r.absences === c.maxRequiredAbsences ? 'warn' : '');
    const met = r.conditions.filter((x) => x.met).length;
    $('cond-met').textContent = met;
    $('cond-total').textContent = r.conditions.length;

    // 경고
    const warns = $('warnings');
    warns.innerHTML = '';
    r.warnings.forEach((w) => {
      const li = document.createElement('li');
      li.textContent = '⚠ ' + w;
      warns.appendChild(li);
    });

    // 수료 조건 체크리스트 (충족 ✓ / 미충족 ✕)
    const conds = $('conds');
    conds.innerHTML = '';
    for (const cond of r.conditions) {
      const li = document.createElement('li');
      li.className = 'cond' + (cond.met ? ' met' : '');
      const icon = document.createElement('span');
      icon.className = 'cond-icon';
      icon.textContent = cond.met ? '✓' : '✕';
      const name = document.createElement('span');
      name.className = 'cond-name';
      name.textContent = cond.name;
      const detail = document.createElement('span');
      detail.className = 'cond-detail';
      detail.textContent = cond.detail;
      li.append(icon, name, detail);
      conds.appendChild(li);
    }

    // 스크롤 시 요약 바
    $('mini-final').textContent = fmt(r.finalAP);
    $('mini-min').textContent = c.minFinalAP;
    $('mini-fill').style.width = pct + '%';
    $('mini-fill').classList.toggle('done', done);
    const allMet = met === r.conditions.length;
    $('mini-cond').textContent = allMet ? '수료 조건 충족' : `수료 조건 ${met}/${r.conditions.length}`;
    $('mini-cond').classList.toggle('done', allMet);
  }

  function setLevel(el, level) {
    el.classList.toggle('warn', level === 'warn');
    el.classList.toggle('danger', level === 'danger');
  }

  // ---------- 렌더: 목록 ----------
  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const MINUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>';

  function dateLabel(d) {
    if (!d) return '일정 미확정';
    const dt = new Date(d + 'T00:00:00');
    return `${dt.getMonth() + 1}/${dt.getDate()}(${'일월화수목금토'[dt.getDay()]})`;
  }

  // 오른쪽 둥근 체크 버튼
  function roundCheck(checked, label, onChange, minus) {
    const wrap = document.createElement('label');
    wrap.className = 'round' + (minus ? ' minus' : '');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.setAttribute('aria-label', label);
    cb.addEventListener('change', () => onChange(cb.checked));
    wrap.appendChild(cb);
    wrap.insertAdjacentHTML('beforeend', minus ? MINUS_SVG : CHECK_SVG);
    return wrap;
  }

  function renderRequired(a) {
    const o = optionOf(a);
    const li = document.createElement('li');
    li.className = 'item req';
    if (o) li.classList.add(o.absent ? 'is-absent' : o.oc > 0 ? 'is-partial' : 'is-attended');
    else if (a.date && a.date < today) li.classList.add('is-pending');

    const body = document.createElement('div');
    body.className = 'body';
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = dateLabel(a.date) + (li.classList.contains('is-pending') ? ' · 기록 필요' : '');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = a.name;

    // 출결 칩: 누르면 휴대폰 기본 선택 창이 뜸
    const chip = document.createElement('label');
    chip.className = 'chip';
    const chipText = document.createElement('span');
    chipText.textContent = o ? `${o.label} · ${scoreText(o)}` : '출결 선택';
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', `${a.name} 출결`);
    const none = document.createElement('option');
    none.value = '';
    none.textContent = '— 아직 기록 안 함 —';
    sel.appendChild(none);
    for (const opt of optionsFor(a)) {
      const el = document.createElement('option');
      el.value = opt.id;
      el.textContent = `${opt.label}  (${scoreText(opt)})`;
      sel.appendChild(el);
    }
    sel.value = o ? o.id : '';
    sel.addEventListener('change', () => {
      if (sel.value) state[a.id] = sel.value;
      else delete state[a.id];
      update();
    });
    chip.append(chipText, sel);
    body.append(meta, name, chip);

    // 빠른 체크: 첫 번째 옵션(대면 참석) 토글
    const first = optionsFor(a)[0];
    const round = roundCheck(!!o && o.id === first.id, `${a.name} ${first.label}`, (on) => {
      if (on) state[a.id] = first.id;
      else delete state[a.id];
      update();
    });

    li.append(body, round);
    return li;
  }

  function scoreText(o) {
    const parts = [`${fmt(o.ap)} AP`];
    if (o.oc > 0) parts.push(`OC ${fmt(o.oc)}`);
    return parts.join(' · ');
  }

  function renderToggle(a) {
    const on = !!state[a.id];
    const isPenalty = a.type === 'penalty';
    const li = document.createElement('li');
    li.className = 'item toggle-item' + (on ? (isPenalty ? ' is-absent' : ' is-attended') : '');

    const body = document.createElement('div');
    body.className = 'body';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = a.name;
    body.appendChild(name);
    if (a.note) {
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = a.note;
      body.appendChild(meta);
    }

    const ap = document.createElement('span');
    ap.className = 'ap';
    ap.textContent = isPenalty ? `−${fmt(a.ap)} AP` : `+${fmt(a.ap)} AP`;

    const round = roundCheck(on, a.name, (v) => {
      if (v) state[a.id] = true;
      else delete state[a.id];
      update();
    }, isPenalty);

    // 행 어디를 눌러도 체크
    li.addEventListener('click', (e) => {
      if (e.target.closest('.round')) return;
      round.querySelector('input').click();
    });

    li.append(body, ap, round);
    return li;
  }

  function renderLists() {
    const byDate = (x, y) => (x.date || '9999').localeCompare(y.date || '9999');
    const groups = { required: $('list-required'), optional: $('list-optional'), penalty: $('list-penalty') };
    Object.values(groups).forEach((el) => (el.innerHTML = ''));

    const required = criteria.activities.filter((a) => a.type === 'required').sort(byDate);
    required.forEach((a) => groups.required.appendChild(renderRequired(a)));
    criteria.activities
      .filter((a) => a.type !== 'required')
      .forEach((a) => groups[a.type].appendChild(renderToggle(a)));

    const recorded = required.filter((a) => state[a.id]).length;
    $('req-count').textContent = `${recorded}/${required.length} 기록`;

    const penCount = criteria.activities.filter((a) => a.type === 'penalty' && state[a.id]).length;
    $('penalty-count').textContent = penCount ? ` (${penCount}개 해당)` : '';
  }

  // 점수 카드가 화면 밖으로 나가면 상단 요약 바 표시
  function watchSummary() {
    const mini = $('mini');
    const io = new IntersectionObserver(([entry]) => {
      const show = !entry.isIntersecting;
      mini.classList.toggle('show', show);
      mini.setAttribute('aria-hidden', String(!show));
    }, { rootMargin: '-120px 0px 0px 0px' });
    io.observe($('conds'));
  }

  function update() {
    saveState();
    renderLists();
    renderSummary();
  }

  // ---------- 시작 ----------
  async function init() {
    try {
      const res = await fetch('criteria.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      criteria = await res.json();
    } catch (e) {
      $('load-error').hidden = false;
      return;
    }

    storageKey = 'ap-checklist:' + criteria.cohort;
    state = loadState();

    $('cohort').textContent = criteria.cohort;
    $('sample-banner').hidden = !criteria.isSample;
    $('demo-banner').hidden = !isDemo;
    $('demo-link').hidden = isDemo || !criteria.demo;
    $('branch-cap').textContent = criteria.branchEventCap;
    if (isDemo) $('reset').textContent = '예시 처음 상태로';

    $('reset').addEventListener('click', () => {
      if (isDemo) {
        state = loadState(); // 시연 모드: 처음 예시 상태로 되돌림
        update();
        return;
      }
      if (!confirm('모든 기록을 지웁니다. 계속할까요?')) return;
      state = {};
      update();
    });

    renderLists();
    renderSummary();
    watchSummary();
  }

  init();
})();
