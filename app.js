(() => {
  'use strict';

  // ---------- Date helpers (local dates as "YYYY-MM-DD" strings, so no timezone surprises) ----------
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
  const diff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const today = () => fmt(new Date());
  const nice = (s, opts = { day: 'numeric', month: 'short' }) => parse(s).toLocaleDateString(undefined, opts);
  const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fmt(parse(s)) === s;

  // ---------- Storage ----------
  const KEY = 'cycle-data-v1';
  const DEFAULTS = { name: '', remindDays: 2, defaultCycle: 28, defaultPeriod: 5, lastBackup: null };

  // Never trust stored or restored settings: keep only known keys with sane values.
  // (A bad value here could break the predictions or be injected into the page.)
  const intIn = (v, lo, hi, dflt) => (Number.isInteger(v) && v >= lo && v <= hi ? v : dflt);
  function cleanSettings(s) {
    s = s && typeof s === 'object' ? s : {};
    return {
      name: typeof s.name === 'string' ? s.name.trim().slice(0, 24) : '',
      remindDays: [1, 2, 3, 5].includes(s.remindDays) ? s.remindDays : DEFAULTS.remindDays,
      defaultCycle: intIn(s.defaultCycle, 15, 60, DEFAULTS.defaultCycle),
      defaultPeriod: intIn(s.defaultPeriod, 1, 14, DEFAULTS.defaultPeriod),
      lastBackup: isDate(s.lastBackup) ? s.lastBackup : null,
    };
  }

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY));
      if (raw && Array.isArray(raw.days)) {
        return { days: [...new Set(raw.days.filter(isDate))].sort(), settings: cleanSettings(raw.settings) };
      }
    } catch (_) { /* corrupted data falls through to a fresh start */ }
    return { days: [], settings: { ...DEFAULTS } };
  }
  let state = load();
  const save = () => localStorage.setItem(KEY, JSON.stringify(state));

  // Ask the browser not to evict our data under storage pressure.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------- Cycle logic ----------
  // Group period days into periods. A gap of one unmarked day still counts as the same period.
  function getPeriods(days) {
    const out = [];
    for (const d of days) {
      const last = out[out.length - 1];
      if (last && diff(last.end, d) <= 2) last.end = d;
      else out.push({ start: d, end: d });
    }
    out.forEach(p => { p.length = diff(p.start, p.end) + 1; });
    return out;
  }

  const avg = arr => Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);

  function getStats(periods) {
    const cycles = [];
    for (let i = 1; i < periods.length; i++) {
      const c = diff(periods[i - 1].start, periods[i].start);
      if (c >= 15 && c <= 60) cycles.push(c); // ignore obvious gaps (missed logging) and mistakes
    }
    const t = today();
    const finished = periods.filter(p => p.end < t).slice(-6).map(p => p.length);
    return {
      avgCycle: cycles.length ? avg(cycles.slice(-6)) : state.settings.defaultCycle,
      avgPeriod: finished.length ? avg(finished) : state.settings.defaultPeriod,
      cycleCount: cycles.length,
    };
  }

  // Ovulation is typically about 14 days before the next period; fertile window is 5 days before to 1 day after.
  const fertileFor = nextStart => {
    const ov = addDays(nextStart, -14);
    return { ov, from: addDays(ov, -5), to: addDays(ov, 1) };
  };

  function getPrediction(periods, stats) {
    if (!periods.length) return null;
    const last = periods[periods.length - 1];
    const t = today();
    const upcoming = [];
    for (let i = 1; i <= 6; i++) upcoming.push(addDays(last.start, stats.avgCycle * i));
    const nextStart = upcoming[0];
    return {
      last, nextStart, upcoming,
      cycleDay: diff(last.start, t) + 1,
      daysUntil: diff(t, nextStart),
      fertile: fertileFor(nextStart),
    };
  }

  // ---------- Rendering ----------
  const $ = id => document.getElementById(id);
  let viewMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })();

  function render() {
    const periods = getPeriods(state.days);
    const stats = getStats(periods);
    const pred = getPrediction(periods, stats);
    $('title').textContent = state.settings.name ? `Hi, ${state.settings.name}` : 'Cycle';
    renderToday(periods, stats, pred);
    renderCalendar(periods, stats, pred);
    renderHistory(periods);
    renderSettings();
  }

  function renderToday(periods, stats, pred) {
    const t = today();
    const el = $('today');
    const markedToday = state.days.includes(t);
    const markedYesterday = state.days.includes(addDays(t, -1));
    let btnLabel = markedToday ? 'Unmark today' : markedYesterday ? 'Still on my period today' : 'My period started today';

    if (!pred) {
      el.innerHTML = `
        <div class="muted">Welcome</div>
        <div class="big">Let's start</div>
        <p class="muted">Tap the button on the first day of your period, or mark your last period in the calendar below. Predictions get better after 2 to 3 cycles.</p>
        <button class="primary" id="todayBtn">${btnLabel}</button>`;
    } else {
      const f = pred.fertile;
      const inFertile = t >= f.from && t <= f.to;
      let head, big, sub;
      if (markedToday) {
        head = 'Period';
        big = `Day ${diff(pred.last.start, t) + 1}`;
        sub = `Usually lasts about ${stats.avgPeriod} days.`;
      } else if (pred.daysUntil > 0) {
        head = `Cycle day ${pred.cycleDay}`;
        big = pred.daysUntil === 1 ? 'Period tomorrow' : `Period in ${pred.daysUntil} days`;
        sub = inFertile
          ? `Fertile window now, until ${nice(f.to)}${t === f.ov ? ' (ovulation day)' : ''}.`
          : t < f.from ? `Fertile window ${nice(f.from)} to ${nice(f.to)}.` : `Expected around ${nice(pred.nextStart, { weekday: 'short', day: 'numeric', month: 'short' })}.`;
      } else if (pred.daysUntil === 0) {
        head = `Cycle day ${pred.cycleDay}`;
        big = 'Period expected today';
        sub = 'Tap the button when it starts.';
      } else {
        const late = -pred.daysUntil;
        head = `Cycle day ${pred.cycleDay}`;
        big = `${late} day${late === 1 ? '' : 's'} late`;
        sub = 'Cycles naturally vary by a few days. Tap the button when it starts.';
      }
      const soon = !markedToday && pred.daysUntil > 0 && pred.daysUntil <= state.settings.remindDays;
      el.innerHTML = `
        <div class="muted">${head}</div>
        <div class="big ${markedToday || pred.daysUntil <= 0 ? 'rose' : ''}">${big}</div>
        <div class="muted">${sub}</div>
        ${soon ? `<div class="banner">Heads up: your period is due ${pred.daysUntil === 1 ? 'tomorrow' : `in ${pred.daysUntil} days`}.</div>` : ''}
        <div class="stats">
          <div class="stat"><b>${stats.avgCycle}</b><span class="small muted">avg cycle</span></div>
          <div class="stat"><b>${stats.avgPeriod}</b><span class="small muted">avg period</span></div>
          <div class="stat"><b>${periods.length}</b><span class="small muted">logged</span></div>
        </div>
        <button class="primary" id="todayBtn">${btnLabel}</button>`;
    }
    $('todayBtn').onclick = () => toggleDay(t);
  }

  function renderCalendar(periods, stats, pred) {
    const t = today();
    const marks = new Map(); // date -> Set of classes
    const add = (d, c) => { if (!marks.has(d)) marks.set(d, new Set()); marks.get(d).add(c); };

    if (pred) {
      for (const start of pred.upcoming) {
        const f = fertileFor(start);
        for (let d = f.from; d <= f.to; d = addDays(d, 1)) add(d, 'fertile');
        add(f.ov, 'ovulation');
        for (let i = 0; i < stats.avgPeriod; i++) {
          const d = addDays(start, i);
          if (d >= t) add(d, 'predicted');
        }
      }
    }
    for (const d of state.days) add(d, 'period');

    $('month').textContent = viewMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const grid = $('grid');
    grid.innerHTML = '';
    const offset = (viewMonth.getDay() + 6) % 7; // Monday first
    const daysInMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
    for (let i = 0; i < offset; i++) grid.insertAdjacentHTML('beforeend', '<div class="day empty"></div>');

    for (let n = 1; n <= daysInMonth; n++) {
      const d = fmt(new Date(viewMonth.getFullYear(), viewMonth.getMonth(), n));
      const set = marks.get(d) || new Set();
      const cls = ['day'];
      if (set.has('period')) cls.push('period');
      else if (set.has('predicted')) cls.push('predicted');
      else if (set.has('fertile')) cls.push('fertile');
      if (set.has('ovulation') && !set.has('period')) cls.push('ovulation');
      if (d === t) cls.push('today');
      if (d > t) cls.push('future');
      const cell = document.createElement('div');
      cell.className = cls.join(' ');
      cell.textContent = n;
      if (d <= t) cell.onclick = () => toggleDay(d);
      grid.appendChild(cell);
    }
  }

  function renderHistory(periods) {
    const ul = $('history');
    if (!periods.length) { ul.innerHTML = '<li class="muted">Nothing logged yet.</li>'; return; }
    const rows = periods.map((p, i) => {
      const next = periods[i + 1];
      const cycle = next ? `${diff(p.start, next.start)}-day cycle` : 'current cycle';
      return `<li><span>${nice(p.start, { day: 'numeric', month: 'short', year: 'numeric' })}<br><span class="small muted">${p.length} day${p.length === 1 ? '' : 's'}</span></span><span class="muted small" style="align-self:center">${cycle}</span></li>`;
    });
    ul.innerHTML = rows.reverse().slice(0, 12).join('');
  }

  function renderSettings() {
    $('name').value = state.settings.name;
    $('remind').value = String(state.settings.remindDays);
    const lb = state.settings.lastBackup;
    if (!state.days.length) $('backupInfo').textContent = '';
    else if (!lb) $('backupInfo').textContent = 'No backup yet. Back up now and then, in case the phone is lost or replaced.';
    else {
      const ago = diff(lb, today());
      $('backupInfo').textContent = `Last backup: ${nice(lb, { day: 'numeric', month: 'short', year: 'numeric' })}${ago > 60 ? '. Time for a new one.' : ''}`;
    }
  }

  // ---------- Actions ----------
  function toggleDay(d) {
    const i = state.days.indexOf(d);
    if (i >= 0) state.days.splice(i, 1);
    else { state.days.push(d); state.days.sort(); }
    save();
    render();
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // Share sheet on phones (Save to Files, Calendar, Mail...), plain download elsewhere.
  async function saveFile(name, text, type) {
    const file = new File([text], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  }

  function buildICS(pred) {
    const n = state.settings.remindDays;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cycle//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    for (const s of pred.upcoming) {
      if (s < today()) continue;
      const d = s.replace(/-/g, '');
      lines.push(
        'BEGIN:VEVENT',
        `UID:cycle-${d}@cycle.local`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${d}`,
        `DTEND;VALUE=DATE:${addDays(s, 1).replace(/-/g, '')}`,
        'SUMMARY:\u{1F338} Period expected',
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:Period expected in ${n} day${n === 1 ? '' : 's'}`,
        `TRIGGER:-PT${n * 24 - 9}H`, // all-day events start at 00:00, so this fires at 09:00, n days before
        'END:VALARM',
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }

  $('prev').onclick = () => { viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1); render(); };
  $('next').onclick = () => { viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1); render(); };

  $('name').onchange = e => { state.settings.name = e.target.value.trim(); save(); render(); };
  $('remind').onchange = e => { state.settings.remindDays = Number(e.target.value); save(); render(); };

  $('ics').onclick = async () => {
    const pred = getPrediction(getPeriods(state.days), getStats(getPeriods(state.days)));
    if (!pred) return toast('Log at least one period first.');
    await saveFile('cycle-reminders.ics', buildICS(pred), 'text/calendar');
  };

  $('export').onclick = async () => {
    const data = JSON.stringify({ app: 'cycle', version: 1, exported: new Date().toISOString(), days: state.days, settings: state.settings }, null, 2);
    if (await saveFile(`cycle-backup-${today()}.json`, data, 'application/json')) {
      state.settings.lastBackup = today();
      save();
      render();
    }
  };

  $('import').onclick = () => $('file').click();
  $('file').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.days)) throw new Error('bad file');
      const days = [...new Set(data.days.filter(isDate))].sort();
      if (!confirm(`Restore ${days.length} period days from this backup? This replaces what is on this phone.`)) return;
      state = { days, settings: cleanSettings(data.settings) };
      save();
      render();
      toast('Backup restored');
    } catch (_) {
      toast('That file is not a valid backup.');
    }
  };

  // Refresh when the app comes back to the foreground on a new day.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  render();
})();
