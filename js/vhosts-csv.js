'use strict';
(function () {
  const COLS = [
    { key: 'apigee_product', label: 'Product' },
    { key: 'platform',       label: 'Platform' },
    { key: 'stage',          label: 'Stage' },
    { key: 'organization',   label: 'Organization' },
    { key: 'environment',    label: 'Environment' },
    { key: 'keystore',       label: 'Keystore' },
    { key: 'reference',      label: 'Reference' },
    { key: 'keyalias',       label: 'Key Alias' },
    { key: 'virtualhost',    label: 'Virtual Host' },
    { key: 'port',           label: 'Port' },
    { key: 'hostalias',      label: 'Host Alias' },
  ];

  const CHIP_COLS = {
    apigee_product: { label: 'Product', values: ['WE', 'GER'] },
    platform:       { label: 'Platform', values: ['LZ2', 'LZR'] },
    stage:          { label: 'Stage',  values: ['dev', 'pre', 'pro'] },
  };

  const TEXT_COLS = COLS.filter(c => !CHIP_COLS[c.key]);

  let rows = [];
  let csvName = '';

  function parseCSV(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
    if (!lines.length) return [];
    const hdr = lines[0].split(',').map(h => h.trim().toLowerCase());
    return lines.slice(1).map(line => {
      const vals = line.split(',');
      const o = {};
      hdr.forEach((h, i) => { o[h] = (vals[i] || '').trim(); });
      return o;
    });
  }

  function stageBadge(s) {
    const cls = { dev: 'info', pre: 'warn', pro: 'accent' }[s] || '';
    return `<span class="badge ${cls}">${esc(s)}</span>`;
  }

  function loadFromFile(onDone) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.onchange = async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      try {
        const text = await f.text();
        rows = parseCSV(text);
        if (!rows.length) throw new Error('CSV vacío o sin datos');
        csvName = f.name;
        try { localStorage.setItem('vhosts-csv', text); localStorage.setItem('vhosts-csv-name', f.name); } catch (e) {}
        if (onDone) onDone();
      } catch (e) { UI.toast('Error: ' + e.message, 'error'); }
    };
    input.click();
  }

  function loadFromCache() {
    try {
      const raw = localStorage.getItem('vhosts-csv');
      if (raw) {
        rows = parseCSV(raw);
        csvName = localStorage.getItem('vhosts-csv-name') || 'caché';
        return rows.length > 0;
      }
    } catch (e) {}
    return false;
  }

  function readChips(container) {
    const sel = {};
    for (const key of Object.keys(CHIP_COLS)) {
      sel[key] = new Set();
      $$(`[data-chip="${key}"]`, container).forEach(cb => {
        if (cb.checked) sel[key].add(cb.dataset.val);
      });
    }
    return sel;
  }

  function readTextFilters(container) {
    const f = {};
    $$('[data-tf]', container).forEach(inp => {
      const v = inp.value.trim().toLowerCase();
      if (v) f[inp.dataset.tf] = v;
    });
    return f;
  }

  function applyFilters(chipSel, textFilters, globalQ) {
    return rows.filter(r => {
      for (const key of Object.keys(chipSel)) {
        if (chipSel[key].size && !chipSel[key].has(r[key])) return false;
      }
      for (const [key, q] of Object.entries(textFilters)) {
        if (!(r[key] || '').toLowerCase().includes(q)) return false;
      }
      if (globalQ) {
        const all = COLS.map(c => r[c.key] || '').join(' ').toLowerCase();
        if (!all.includes(globalQ)) return false;
      }
      return true;
    });
  }

  function buildTable(filtered) {
    if (!filtered.length) return '<div class="empty">Sin resultados con estos filtros.</div>';
    const ths = COLS.map(c => `<th>${esc(c.label)}</th>`).join('');
    const trs = filtered.map(r => {
      const tds = COLS.map(c => {
        const v = r[c.key] || '';
        if (c.key === 'stage') return `<td>${stageBadge(v)}</td>`;
        return `<td>${esc(v)}</td>`;
      }).join('');
      return `<tr>${tds}</tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="grid"><tr>${ths}</tr>${trs}</table></div>`;
  }

  function toClipboard(filtered) {
    const header = COLS.map(c => c.label).join('\t');
    const body = filtered.map(r => COLS.map(c => r[c.key] || '').join('\t')).join('\n');
    return header + '\n' + body;
  }

  function renderPage(view) {
    const hasCache = loadFromCache();

    if (!rows.length && !hasCache) {
      view.innerHTML = `
        <div class="msg info">Carga el CSV generado por el script de inventario de virtual hosts.</div>
        <p class="muted small" style="margin-top:8px">El CSV debe tener las cabeceras: apigee_product, platform, stage, organization, environment, keystore, reference, keyalias, virtualhost, port, hostalias</p>
        <p style="margin-top:8px"><button class="btn small" type="button" data-pick>Seleccionar CSV</button></p>`;
      $('[data-pick]', view).onclick = () => loadFromFile(() => App.render());
      return;
    }

    view.innerHTML = `
      <div class="row between" style="margin-bottom:10px">
        <span class="muted small" data-info></span>
        <div class="row" style="gap:6px">
          <button class="btn small" type="button" data-pick>Cambiar CSV</button>
          <button class="btn small primary" type="button" data-copy>Copiar tabla</button>
        </div>
      </div>
      <div class="card" style="padding:.8rem 1rem">
        <div class="row wrap" style="gap:6px 16px;margin-bottom:10px" data-chips></div>
        <input type="search" style="width:100%" placeholder="Buscar en todos los campos…" data-gq>
      </div>
      <div class="card" style="padding:.8rem 1rem">
        <div class="row wrap" style="gap:6px 10px;margin-bottom:10px" data-texts></div>
        <div data-table></div>
      </div>`;

    const chipsEl = $('[data-chips]', view);
    const textsEl = $('[data-texts]', view);
    const tableEl = $('[data-table]', view);
    const infoEl  = $('[data-info]', view);
    const gqEl    = $('[data-gq]', view);

    for (const [key, cfg] of Object.entries(CHIP_COLS)) {
      const saved = Store.get('vhcsv-chip-' + key, null);
      chipsEl.insertAdjacentHTML('beforeend',
        `<span class="muted small">${esc(cfg.label)}</span>` +
        cfg.values.map(v => {
          const checked = saved ? (saved.includes(v) ? 'checked' : '') : 'checked';
          return `<label class="check"><input type="checkbox" ${checked} data-chip="${key}" data-val="${esc(v)}"> ${esc(v.toUpperCase())}</label>`;
        }).join('') + '<span class="sep"></span>'
      );
    }

    TEXT_COLS.forEach(c => {
      textsEl.insertAdjacentHTML('beforeend',
        `<label class="field" style="margin-bottom:0;min-width:120px;flex:1;max-width:200px">
          <span>${esc(c.label)}</span>
          <input type="search" data-tf="${c.key}" placeholder="filtrar…" style="padding:.35rem .5rem;font-size:12px">
        </label>`
      );
    });

    let lastFiltered = [];

    function draw() {
      const chips = readChips(chipsEl);
      for (const key of Object.keys(CHIP_COLS)) {
        Store.set('vhcsv-chip-' + key, [...chips[key]]);
      }
      const tf = readTextFilters(textsEl);
      const gq = gqEl.value.trim().toLowerCase();
      lastFiltered = applyFilters(chips, tf, gq);
      infoEl.textContent = `${csvName} · ${lastFiltered.length} de ${rows.length} registros`;
      tableEl.innerHTML = buildTable(lastFiltered);
    }

    const dDraw = debounce(draw, 180);
    $$('[data-chip]', chipsEl).forEach(cb => { cb.onchange = draw; });
    $$('[data-tf]', textsEl).forEach(inp => { inp.addEventListener('input', dDraw); });
    gqEl.addEventListener('input', dDraw);

    $('[data-pick]', view).onclick = () => loadFromFile(() => App.render());
    $('[data-copy]', view).onclick = () => {
      if (!lastFiltered.length) { UI.toast('No hay datos que copiar', 'warn'); return; }
      UI.copy(toClipboard(lastFiltered), `${lastFiltered.length} filas copiadas`);
    };

    draw();
  }

  App.register({
    id: 'vhosts-csv',
    title: 'VHosts CSV',
    sub: 'inventario virtual hosts desde CSV',
    group: 'Principal',
    keywords: 'virtualhost csv inventario apigee product platform stage keystore hostalias',
    render(view) { renderPage(view); },
  });
})();
