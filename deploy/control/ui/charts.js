// Small SVG chart kit for the dashboard: line/area, columns, stacked rows, ring and sparkline.
// Specs: 2px lines, ~10% area wash, ≤24px bars with 4px rounded data-end, 1px recessive grid,
// dashed reference line with name + value, hover crosshair/tooltip, every chart has a table view.
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  };
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const NUM = new Intl.NumberFormat('en-US');
  const fmtNum = v => v == null ? '—' : NUM.format(Math.round(v * 10) / 10);

  // "nice" axis max and ticks
  function niceMax(v) {
    if (!(v > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  }

  function tooltip(host) {
    let tt = host.querySelector('.tt');
    if (!tt) { tt = document.createElement('div'); tt.className = 'tt'; host.appendChild(tt); }
    return {
      show(x, y, title, rows) {
        tt.replaceChildren();
        const t = document.createElement('div'); t.className = 'tt-t'; t.textContent = title; tt.appendChild(t);
        for (const r of rows) {
          const row = document.createElement('div'); row.className = 'tt-r';
          const k = document.createElement('i'); k.style.background = r.color || 'var(--ink-3)';
          const b = document.createElement('b'); b.textContent = r.value;
          const s = document.createElement('span'); s.textContent = r.name;
          row.append(k, b, s); tt.appendChild(row);
        }
        tt.classList.add('on');
        const w = tt.offsetWidth, h = tt.offsetHeight, W = host.clientWidth;
        let left = x + 14; if (left + w > W) left = x - w - 14; if (left < 0) left = 0;
        tt.style.left = left + 'px'; tt.style.top = Math.max(0, y - h - 10) + 'px';
      },
      hide() { tt.classList.remove('on'); }
    };
  }

  // Re-draw on resize (each chart keeps its own last options)
  const ro = new ResizeObserver(entries => { for (const e of entries) if (e.target._draw) e.target._draw(); });
  function mount(host, draw) {
    host._draw = draw;
    if (!host._observed) { ro.observe(host); host._observed = true; }
    draw();
  }

  // ---------- line / area over time ----------
  // opts: { points:[{t,v}], color:'--c-1', name, fmt:v=>str, fmtT:t=>str, fmtAxisT, yMax, ref:{v,label}, area:true, step }
  function line(host, opts) {
    mount(host, () => {
      const W = host.clientWidth, H = host.clientHeight; if (!W || !H) return;
      host.querySelector('svg')?.remove();
      const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.name });
      host.prepend(svg);
      const pad = { l: 44, r: 14, t: 14, b: 26 };
      const pts = (opts.points || []).filter(p => p.t != null);
      const vals = pts.map(p => p.v).filter(v => v != null);
      const color = css(opts.color || '--c-1');
      if (!vals.length) {
        el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'no-data' }, svg).textContent = opts.empty || 'لا توجد بيانات في هذه الفترة بعد';
        return;
      }
      const t0 = opts.from ?? pts[0].t, t1 = opts.to ?? pts[pts.length - 1].t;
      const yMax = opts.yMax || niceMax(Math.max(...vals, opts.ref ? opts.ref.v : 0) * 1.08);
      const X = t => pad.l + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
      const Y = v => pad.t + (1 - v / yMax) * (H - pad.t - pad.b);
      // grid + y ticks
      for (let i = 0; i <= 4; i++) {
        const v = yMax * i / 4, y = Y(v);
        el('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: i ? 'grid-l' : 'axis' }, svg);
        el('text', { x: pad.l - 8, y: y + 4, 'text-anchor': 'end', class: 'tick' }, svg).textContent = (opts.fmtAxis || fmtNum)(v);
      }
      // x ticks
      const n = Math.max(2, Math.min(6, Math.floor((W - pad.l - pad.r) / 110)));
      for (let i = 0; i <= n; i++) {
        const t = t0 + (t1 - t0) * i / n;
        el('text', { x: X(t), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n ? 'end' : 'middle', class: 'tick' }, svg).textContent = opts.fmtAxisT(t);
      }
      // segments split on gaps (null or a hole > 2.5 steps)
      const segs = []; let cur = [];
      const gap = (opts.step || 0) * 2.5;
      pts.forEach((p, i) => {
        const prev = pts[i - 1];
        if (p.v == null || (gap && prev && p.t - prev.t > gap)) { if (cur.length) segs.push(cur); cur = []; }
        if (p.v != null) cur.push(p);
      });
      if (cur.length) segs.push(cur);
      const id = 'g' + Math.random().toString(36).slice(2, 8);
      const defs = el('defs', {}, svg), lg = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
      el('stop', { offset: 0, 'stop-color': color, 'stop-opacity': .22 }, lg); el('stop', { offset: 1, 'stop-color': color, 'stop-opacity': 0 }, lg);
      for (const s of segs) {
        const d = s.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join('');
        if (opts.area !== false && s.length > 1) el('path', { d: d + `L${X(s[s.length - 1].t)} ${Y(0)}L${X(s[0].t)} ${Y(0)}Z`, fill: `url(#${id})` }, svg);
        el('path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
        if (s.length === 1) el('circle', { cx: X(s[0].t), cy: Y(s[0].v), r: 3, fill: color }, svg);
      }
      if (opts.ref && opts.ref.v <= yMax) {
        const y = Y(opts.ref.v);
        el('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: 'ref' }, svg);
        el('text', { x: W - pad.r, y: y - 6, 'text-anchor': 'end', class: 'ref-t' }, svg).textContent = opts.ref.label;
      }
      // end marker with a surface ring
      const last = segs.length && segs[segs.length - 1][segs[segs.length - 1].length - 1];
      if (last) el('circle', { cx: X(last.t), cy: Y(last.v), r: 4.5, fill: color, stroke: css('--surface'), 'stroke-width': 2 }, svg);
      // hover: crosshair snaps to the nearest point
      const xh = el('line', { y1: pad.t, y2: H - pad.b, class: 'xh' }, svg);
      const dot = el('circle', { r: 5, fill: color, stroke: css('--surface'), 'stroke-width': 2, opacity: 0 }, svg);
      const hit = el('rect', { x: pad.l, y: 0, width: W - pad.l - pad.r, height: H, class: 'hit', tabindex: 0 }, svg);
      const tt = tooltip(host);
      let idx = -1;
      const at = i => {
        idx = Math.max(0, Math.min(pts.length - 1, i));
        const p = pts[idx], x = X(p.t);
        xh.setAttribute('x1', x); xh.setAttribute('x2', x);
        if (p.v != null) { dot.setAttribute('cx', x); dot.setAttribute('cy', Y(p.v)); dot.setAttribute('opacity', 1); } else dot.setAttribute('opacity', 0);
        host.classList.add('hover');
        tt.show(x, p.v != null ? Y(p.v) : H / 2, opts.fmtT(p.t), [{ color, value: p.v == null ? 'لا بيانات' : opts.fmt(p.v), name: opts.name }, ...(opts.extra ? opts.extra(p) : [])]);
      };
      const near = x => { let b = 0, bd = Infinity; pts.forEach((p, i) => { const d = Math.abs(X(p.t) - x); if (d < bd) { bd = d; b = i; } }); return b; };
      hit.addEventListener('pointermove', e => { const r = svg.getBoundingClientRect(); at(near((e.clientX - r.left) * W / r.width)); });
      const leave = () => { host.classList.remove('hover'); dot.setAttribute('opacity', 0); tt.hide(); };
      hit.addEventListener('pointerleave', leave); hit.addEventListener('blur', leave);
      hit.addEventListener('focus', () => at(idx < 0 ? pts.length - 1 : idx));
      hit.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { at(idx - 1); e.preventDefault(); } if (e.key === 'ArrowRight') { at(idx + 1); e.preventDefault(); } });
    });
  }

  // ---------- columns (one series) ----------
  // opts: { items:[{label, v, title, extra:[{name,value}]}], color, max, fmt, name }
  function columns(host, opts) {
    mount(host, () => {
      const W = host.clientWidth, H = host.clientHeight; if (!W || !H) return;
      host.querySelector('svg')?.remove();
      const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.name });
      host.prepend(svg);
      const pad = { l: 44, r: 8, t: 12, b: 26 }, items = opts.items || [], color = css(opts.color || '--c-1');
      const yMax = opts.max || niceMax(Math.max(1, ...items.map(i => i.v || 0)));
      const Y = v => pad.t + (1 - v / yMax) * (H - pad.t - pad.b);
      for (let i = 0; i <= 4; i++) {
        const v = yMax * i / 4, y = Y(v);
        el('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: i ? 'grid-l' : 'axis' }, svg);
        el('text', { x: pad.l - 8, y: y + 4, 'text-anchor': 'end', class: 'tick' }, svg).textContent = opts.fmtAxis ? opts.fmtAxis(v) : fmtNum(v);
      }
      if (!items.some(i => i.v != null)) {
        el('text', { x: (W + pad.l) / 2, y: H / 2, 'text-anchor': 'middle', class: 'no-data' }, svg).textContent = opts.empty || 'لا توجد بيانات بعد';
      }
      const band = (W - pad.l - pad.r) / Math.max(1, items.length), bw = Math.min(24, band * .62), r = Math.min(4, bw / 2);
      const tt = tooltip(host), every = Math.ceil(items.length / Math.max(1, Math.floor((W - pad.l) / 46)));
      items.forEach((it, i) => {
        const cx = pad.l + band * i + band / 2;
        if (i % every === 0 || i === items.length - 1) el('text', { x: cx, y: H - 6, 'text-anchor': 'middle', class: 'tick' }, svg).textContent = it.label;
        if (it.v == null) {   // no record that day: a faint stub, not a zero bar
          el('rect', { x: cx - bw / 2, y: Y(0) - 2, width: bw, height: 2, rx: 1, fill: css('--c-axis') }, svg);
        } else {
          const y = Y(it.v), h = Math.max(0, Y(0) - y);
          // rounded data-end, square at the baseline
          const d = h <= r ? `M${cx - bw / 2} ${Y(0)}h${bw}v${-h}h${-bw}Z`
            : `M${cx - bw / 2} ${Y(0)}V${y + r}Q${cx - bw / 2} ${y} ${cx - bw / 2 + r} ${y}H${cx + bw / 2 - r}Q${cx + bw / 2} ${y} ${cx + bw / 2} ${y + r}V${Y(0)}Z`;
          el('path', { d, fill: color, class: 'bar' }, svg);
        }
        // the hit target is the whole band, bigger than the bar
        const hit = el('rect', { x: cx - band / 2, y: pad.t, width: band, height: H - pad.t - pad.b, fill: 'transparent', tabindex: 0, class: 'bar-hit' }, svg);
        const show = () => tt.show(cx, it.v == null ? Y(0) : Y(it.v), it.title || it.label,
          [{ color, value: it.v == null ? 'لا بيانات' : opts.fmt(it.v), name: opts.name }, ...(it.extra || [])]);
        hit.addEventListener('pointerenter', show); hit.addEventListener('focus', show);
        hit.addEventListener('pointerleave', () => tt.hide()); hit.addEventListener('blur', () => tt.hide());
      });
    });
  }

  // ---------- horizontal stacked rows (2 parts, legend + direct labels) ----------
  // opts: { rows:[{label, parts:[v1, v2]}], series:[{name,color}] }
  function stackRows(host, opts) {
    host.replaceChildren();
    const max = Math.max(1, ...opts.rows.map(r => r.parts.reduce((a, b) => a + b, 0)));
    const tt = tooltip(host);
    for (const r of opts.rows) {
      const total = r.parts.reduce((a, b) => a + b, 0);
      const row = document.createElement('div'); row.className = 'srow';
      row.innerHTML = '<div class="srow-h"><span></span><b></b></div><div class="srow-bar"></div>';
      row.querySelector('span').textContent = r.label;
      row.querySelector('b').textContent = opts.fmtTotal ? opts.fmtTotal(r) : total;
      const bar = row.querySelector('.srow-bar');
      r.parts.forEach((v, i) => {
        if (!v) return;
        const seg = document.createElement('i'); seg.tabIndex = 0;
        seg.style.width = (v / max * 100) + '%'; seg.style.background = `var(${opts.series[i].color})`;
        const show = () => { const hr = host.getBoundingClientRect(), sr = seg.getBoundingClientRect();
          tt.show(sr.left - hr.left + sr.width / 2, sr.top - hr.top, r.label, opts.series.map((s, j) => ({ color: `var(${s.color})`, value: fmtNum(r.parts[j]), name: s.name }))); };
        seg.addEventListener('pointerenter', show); seg.addEventListener('focus', show);
        seg.addEventListener('pointerleave', () => tt.hide()); seg.addEventListener('blur', () => tt.hide());
        bar.appendChild(seg);
      });
      host.appendChild(row);
    }
  }

  // ---------- ring meter (one value of a whole) ----------
  function ring(host, frac, color = '--gold') {
    frac = Math.max(0, Math.min(1, frac || 0));
    const R = 28, C = 2 * Math.PI * R;
    host.innerHTML = '';
    const svg = el('svg', { viewBox: '0 0 66 66', 'aria-hidden': 'true' }, host);
    el('circle', { cx: 33, cy: 33, r: R, fill: 'none', stroke: 'var(--surface-3)', 'stroke-width': 6 }, svg);
    const c = el('circle', { cx: 33, cy: 33, r: R, fill: 'none', stroke: `var(${color})`, 'stroke-width': 6, 'stroke-linecap': 'round',
      'stroke-dasharray': `${C} ${C}`, 'stroke-dashoffset': C, transform: 'rotate(-90 33 33)', style: 'transition:stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)' }, svg);
    const t = el('text', { x: 33, y: 37.5, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 13, 'font-weight': 700, 'font-family': 'inherit' }, svg);
    t.textContent = Math.round(frac * 100) + '%';
    requestAnimationFrame(() => requestAnimationFrame(() => c.setAttribute('stroke-dashoffset', C * (1 - frac))));
  }

  // ---------- sparkline (decorative trend under a KPI; the number above it is the data) ----------
  function spark(host, values, color = '--c-1') {
    mount(host, () => {
      const W = host.clientWidth, H = host.clientHeight; host.innerHTML = '';
      const v = values.filter(x => x != null); if (v.length < 2 || !W) return;
      const max = Math.max(...v) || 1, min = Math.min(...v, 0);
      const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, host);
      const X = i => i / (values.length - 1) * W, Y = x => H - 4 - (x - min) / (max - min || 1) * (H - 12);
      let d = '', first = null, lastX = 0;
      values.forEach((x, i) => { if (x == null) return; d += (first == null ? 'M' : 'L') + X(i) + ' ' + Y(x); if (first == null) first = i; lastX = X(i); });
      const id = 's' + Math.random().toString(36).slice(2, 8), col = css(color);
      const lg = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 }, el('defs', {}, svg));
      el('stop', { offset: 0, 'stop-color': col, 'stop-opacity': .25 }, lg); el('stop', { offset: 1, 'stop-color': col, 'stop-opacity': 0 }, lg);
      el('path', { d: d + `L${lastX} ${H}L${X(first)} ${H}Z`, fill: `url(#${id})` }, svg);
      el('path', { d, fill: 'none', stroke: col, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }, svg);
    });
  }

  // ---------- table view for any chart card ----------
  function table(host, head, rows) {
    host.replaceChildren();
    const wrap = document.createElement('div'); wrap.className = 'tbl-wrap';
    const t = document.createElement('table'); t.className = 'data-table';
    const tr = t.createTHead().insertRow();
    for (const h of head) { const th = document.createElement('th'); th.textContent = h; tr.appendChild(th); }
    const tb = t.createTBody();
    for (const r of rows) { const row = tb.insertRow(); for (const c of r) row.insertCell().textContent = c; }
    wrap.appendChild(t); host.appendChild(wrap);
  }

  window.Charts = { line, columns, stackRows, ring, spark, table, fmtNum };
})();
