'use strict';
(function () {
  let inv = null;

  function dims() {
    const lz = new Set(), rg = new Set(), env = new Set();
    for (const col of ['virtualhosts', 'products', 'apps']) {
      for (const it of (inv[col] || [])) {
        if (it.lz) lz.add(it.lz);
        if (it.region) rg.add(it.region);
        if (it.env) env.add(it.env);
      }
    }
    return { lz: [...lz].sort(), rg: [...rg].sort(), env: [...env].sort() };
  }

  async function loadInv() {
    try {
      const r = await fetch('apigee-inventario.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      inv = await r.json();
      try { localStorage.setItem('apigee-inv', JSON.stringify(inv)); } catch (e) {}
      return 'file';
    } catch (e) {}
    try {
      const raw = localStorage.getItem('apigee-inv');
      if (raw) { inv = JSON.parse(raw); return 'cache'; }
    } catch (e) {}
    return null;
  }

  function pickInv(onDone) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data.virtualhosts && !data.products && !data.apps) throw new Error('Formato no válido');
        inv = data;
        try { localStorage.setItem('apigee-inv', JSON.stringify(inv)); } catch (e) {}
        if (onDone) onDone();
      } catch (e) { UI.toast('Error: ' + e.message, 'error'); }
    };
    input.click();
  }

  function filterBar(container, onChange) {
    const d = dims();
    container.innerHTML = `
      <div class="row wrap" style="gap:4px 14px;margin-bottom:10px">
        <span class="muted small">LZ</span>
        ${d.lz.map(l => `<label class="check"><input type="checkbox" checked data-f="lz" data-v="${esc(l)}"> ${esc(l)}</label>`).join('')}
        <span class="sep"></span>
        <span class="muted small">Región</span>
        ${d.rg.map(r => `<label class="check"><input type="checkbox" checked data-f="rg" data-v="${esc(r)}"> ${esc(r)}</label>`).join('')}
        <span class="sep"></span>
        <span class="muted small">Entorno</span>
        ${d.env.map(e => `<label class="check"><input type="checkbox" checked data-f="env" data-v="${esc(e)}"> ${esc(e.toUpperCase())}</label>`).join('')}
      </div>`;
    const saved = Store.get('apigee-filters', null);
    if (saved) $$('[data-f]', container).forEach(cb => {
      const k = cb.dataset.f + ':' + cb.dataset.v;
      if (k in saved) cb.checked = saved[k];
    });
    const read = () => {
      const lz = new Set(), rg = new Set(), env = new Set(), state = {};
      $$('[data-f]', container).forEach(cb => {
        state[cb.dataset.f + ':' + cb.dataset.v] = cb.checked;
        if (!cb.checked) return;
        if (cb.dataset.f === 'lz') lz.add(cb.dataset.v);
        else if (cb.dataset.f === 'rg') rg.add(cb.dataset.v);
        else env.add(cb.dataset.v);
      });
      Store.set('apigee-filters', state);
      return { lz, rg, env };
    };
    $$('[data-f]', container).forEach(cb => { cb.onchange = () => onChange(read()); });
    return read;
  }

  function hit(it, sel) { return sel.lz.has(it.lz) && sel.rg.has(it.region) && sel.env.has(it.env); }

  function origin(it) {
    const c = { dev: 'info', pre: 'warn', pro: 'accent' }[it.env] || '';
    return `<span class="badge ${c}" style="font-size:11px">${esc(it.lz)} ${esc(it.region)} ${esc(it.env.toUpperCase())}</span>`;
  }

  function tabVHosts(root) {
    root.innerHTML = '<div data-fb></div><div class="card"><input type="search" style="width:100%;margin-bottom:12px" placeholder="Buscar por nombre, alias, puerto, referencia…" data-q><div data-body></div></div>';
    const body = $('[data-body]', root), search = $('[data-q]', root);
    let sel;

    function draw() {
      const all = (inv.virtualhosts || []).filter(v => hit(v, sel));
      const q = search.value.trim().toLowerCase();
      const f = all.filter(v => !q || [v.name, ...(v.hostAliases || []), v.port, v.keyStore, v.keyAlias, v.trustStore].join(' ').toLowerCase().includes(q));
      if (!all.length) { body.innerHTML = '<div class="empty">No hay virtual hosts con estos filtros.</div>'; return; }
      body.innerHTML = `
        <div class="muted small" style="margin-bottom:8px">${f.length}${f.length !== all.length ? ' de ' + all.length : ''} virtual hosts</div>
        <div class="table-wrap"><table class="grid">
          <tr><th>Origen</th><th>Nombre</th><th>Alias</th><th>Puerto</th><th>Referencia (SSL)</th></tr>
          ${f.map(v => {
            const al = (v.hostAliases || []).join(', ');
            const p = [];
            if (v.keyStore) p.push('KS: ' + v.keyStore);
            if (v.keyAlias) p.push('Alias: ' + v.keyAlias);
            if (v.trustStore) p.push('TS: ' + v.trustStore);
            if (v.clientAuthEnabled === 'true') p.push('mTLS');
            const ref = p.join(' · ') || (v.sslEnabled === 'true' ? 'SSL' : '—');
            return `<tr><td>${origin(v)}</td><td class="mono">${esc(v.name)}</td><td>${esc(al)}</td><td>${esc(v.port)}</td><td class="mono small">${esc(ref)}</td></tr>`;
          }).join('')}
        </table></div>`;
    }

    const read = filterBar($('[data-fb]', root), s => { sel = s; draw(); });
    sel = read();
    search.addEventListener('input', debounce(draw, 200));
    draw();
  }

  function tabRelations(root) {
    root.innerHTML = '<div data-fb></div><div class="card"><input type="search" style="width:100%;margin-bottom:12px" placeholder="Buscar por app, producto, proxy, developer…" data-q><div data-body></div></div>';
    const body = $('[data-body]', root), search = $('[data-q]', root);
    let sel;

    function draw() {
      const prodMap = {};
      for (const p of (inv.products || [])) {
        if (!hit(p, sel)) continue;
        prodMap[p.lz + ':' + p.region + ':' + p.env + ':' + p.name] = p.proxies || [];
      }
      const rows = [];
      for (const a of (inv.apps || [])) {
        if (!hit(a, sel)) continue;
        const prods = a.products || [];
        if (!prods.length) { rows.push({ lz: a.lz, region: a.region, env: a.env, app: a.name, developer: a.developer, product: '—', proxies: [], status: '—' }); continue; }
        for (const p of prods) {
          const k = a.lz + ':' + a.region + ':' + a.env + ':' + p.name;
          rows.push({ lz: a.lz, region: a.region, env: a.env, app: a.name, developer: a.developer, product: p.name, proxies: prodMap[k] || [], status: p.status || '—' });
        }
      }
      const q = search.value.trim().toLowerCase();
      const f = rows.filter(r => !q || [r.app, r.developer, r.product, ...r.proxies, r.status].join(' ').toLowerCase().includes(q));
      if (!rows.length) { body.innerHTML = '<div class="empty">No hay apps con estos filtros.</div>'; return; }
      body.innerHTML = `
        <div class="muted small" style="margin-bottom:8px">${f.length}${f.length !== rows.length ? ' de ' + rows.length : ''} relaciones</div>
        <div class="table-wrap"><table class="grid">
          <tr><th>Origen</th><th>App</th><th>Developer</th><th>Producto</th><th>Proxies</th><th>Estado</th></tr>
          ${f.map(r => `<tr>
            <td>${origin(r)}</td>
            <td>${esc(r.app)}</td>
            <td class="small muted">${esc(r.developer)}</td>
            <td>${esc(r.product)}</td>
            <td class="mono small">${r.proxies.map(esc).join('<br>')}</td>
            <td>${r.status === 'approved' ? '<span class="badge ok">approved</span>' : r.status === 'revoked' ? '<span class="badge err">revoked</span>' : '<span class="badge">' + esc(r.status) + '</span>'}</td>
          </tr>`).join('')}
        </table></div>`;
    }

    const read = filterBar($('[data-fb]', root), s => { sel = s; draw(); });
    sel = read();
    search.addEventListener('input', debounce(draw, 200));
    draw();
  }

  App.register({
    id: 'apigee',
    title: 'Apigee',
    sub: 'virtual hosts · apps · proxies',
    group: 'Principal',
    keywords: 'apigee virtual host virtualhost api producto product proxy app developer landing zone lz2 lzr',
    render(view) {
      view.innerHTML = '<div class="msg info">Cargando inventario…</div>';
      loadInv().then(src => {
        if (!src) {
          view.innerHTML = `<div class="msg warn">No se ha podido cargar <b>apigee-inventario.json</b>.</div>
            <p class="muted small" style="margin-top:8px">Genera el inventario ejecutando: <code>python scripts/apigee_inventario.py</code></p>
            <p style="margin-top:8px"><button class="btn small" type="button" data-pick>Seleccionar archivo</button></p>`;
          $('[data-pick]', view).onclick = () => pickInv(() => App.render());
          return;
        }
        const gen = inv.generated ? new Date(inv.generated).getTime() : 0;
        const srcLabel = src === 'cache' ? ' (caché)' : '';
        view.innerHTML = `
          <div class="muted small" style="margin-bottom:8px">
            Inventario${srcLabel}${gen ? ' · generado ' + UI.ago(gen) : ''}
            · ${(inv.virtualhosts || []).length} vhosts
            · ${(inv.products || []).length} productos
            · ${(inv.apps || []).length} apps
          </div>
          <div class="tabs">
            <button type="button" data-tab="vhosts">Virtual Hosts</button>
            <button type="button" data-tab="relations">Apps / Productos / Proxies</button>
          </div>
          <div data-pane></div>`;

        let pane = $('[data-pane]', view);
        const show = t => {
          Store.set('apigee-tab', t);
          $$('.tabs button', view).forEach(b => b.classList.toggle('active', b.dataset.tab === t));
          const p = pane.cloneNode(false);
          pane.replaceWith(p);
          pane = p;
          if (t === 'relations') tabRelations(p); else tabVHosts(p);
        };
        $$('.tabs button', view).forEach(b => { b.onclick = () => show(b.dataset.tab); });
        show(Store.get('apigee-tab', 'vhosts'));
      });
    },
  });
})();
