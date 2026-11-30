'use strict';
(function () {

  /* ── Datos: editar aquí directamente ── */
  const SECTIONS = [
    { id: 'we-lz2', title: 'WE antigua LZ2', rows: [
      { env: 'DEV', name: 'DEV Hub WE LZ2', url: '#', user: 'user dev', pass: 'password dev' },
      { env: 'PRE', name: 'PRE Hub WE LZ2', url: '#', user: 'user pre', pass: 'password pre' },
      { env: 'PRO', name: 'PRO Hub WE LZ2', url: '#', user: 'user pro', pass: 'password pro' },
    ]},
    { id: 'we-lzr', title: 'WE nueva LZR', rows: [
      { env: 'DEV', name: 'DEV Hub WE LZR', url: '#', user: 'user dev', pass: 'password dev' },
      { env: 'PRE', name: 'PRE Hub WE LZR', url: '#', user: 'user pre', pass: 'password pre' },
      { env: 'PRO', name: 'PRO Hub WE LZR', url: '#', user: 'user pro', pass: 'password pro' },
    ]},
    { id: 'ger-lz2', title: 'GER vieja LZ2', rows: [
      { env: 'DEV', name: 'DEV Hub GER LZ2', url: '#', user: 'user dev', pass: 'password dev' },
      { env: 'PRE', name: 'PRE Hub GER LZ2', url: '#', user: 'user pre', pass: 'password pre' },
      { env: 'PRO', name: 'PRO Hub GER LZ2', url: '#', user: 'user pro', pass: 'password pro' },
    ]},
    { id: 'ger-lzr', title: 'GER nueva LZR', rows: [
      { env: 'DEV', name: 'DEV Hub GER LZR', url: '#', user: 'user dev', pass: 'password dev' },
      { env: 'PRE', name: 'PRE Hub GER LZR', url: '#', user: 'user pre', pass: 'password pre' },
      { env: 'PRO', name: 'PRO Hub GER LZR', url: '#', user: 'user pro', pass: 'password pro' },
    ]},
  ];

  const EXTRAS = [
    { label: 'GER PRO (fleet manager)', url: '#', note: 'link para entrar a través de Amazon' },
  ];
  /* ── Fin datos ── */

  function envBadge(env) {
    const cls = { DEV: 'info', PRE: 'warn', PRO: 'accent' }[env] || '';
    return `<span class="badge ${cls}">${esc(env)}</span>`;
  }

  function masked(pass) {
    return '<span class="pass-mask">' + '•'.repeat(Math.min(pass.length, 16)) + '</span>';
  }

  function copyCell(val, label) {
    if (!val) { UI.toast('Nada que copiar', 'warn'); return; }
    UI.copy(val, label + ' copiado');
  }

  function renderPage(view) {
    const allIds = SECTIONS.reduce((o, s) => { o[s.id] = true; return o; }, {});
    const collapsed = Store.get('apigee-urls-collapsed', allIds);

    const sectionsHtml = SECTIONS.map((sec, si) => {
      const open = !collapsed[sec.id];
      const arrow = open ? '▾' : '▸';
      const rowsHtml = sec.rows.map((r, ri) => `<tr data-row="${si}-${ri}">
          <td>${envBadge(r.env)}</td>
          <td><a class="env-link" href="${esc(r.url)}" target="_blank" rel="noopener" data-env-link data-si="${si}" data-ri="${ri}">${esc(r.name)} ↗</a></td>
          <td class="mono small">${esc(r.user)} <button type="button" class="btn-copy" data-cp-user data-si="${si}" data-ri="${ri}" title="Copiar usuario">copiar</button></td>
          <td class="mono small">${masked(r.pass)} <button type="button" class="btn-copy" data-cp-pass data-si="${si}" data-ri="${ri}" title="Copiar contraseña">copiar</button></td>
        </tr>`).join('');

      return `<div class="card" data-sec-card="${si}">
        <div class="card-head sec-toggle" data-toggle="${sec.id}" style="cursor:pointer;user-select:none">
          <h3><span class="toggle-arrow">${arrow}</span> ${esc(sec.title)}</h3>
        </div>
        <div class="sec-body" ${open ? '' : 'style="display:none"'}>
          <div class="table-wrap"><table class="grid urls-table">
            <tr><th></th><th>Entorno</th><th>Usuario</th><th>Contraseña</th></tr>
            ${rowsHtml}
          </table></div>
        </div>
      </div>`;
    }).join('');

    const extrasHtml = EXTRAS.map(ex =>
      `<div class="row" style="gap:8px;align-items:baseline">
        <span class="muted small">${esc(ex.note)}</span>
        <a class="env-link" href="${esc(ex.url)}" target="_blank" rel="noopener">${esc(ex.label)} ↗</a>
      </div>`
    ).join('');

    view.innerHTML = `
      <p class="muted small" style="margin-bottom:12px">Haz clic en un entorno para abrirlo. La fila queda marcada para identificar las credenciales.</p>
      ${sectionsHtml}
      ${extrasHtml ? `<div class="card" style="margin-top:4px"><h3 style="margin-bottom:.6rem">Otros enlaces</h3>${extrasHtml}</div>` : ''}`;

    view.addEventListener('click', e => {
      const toggle = e.target.closest('[data-toggle]');
      if (toggle) {
        const id = toggle.dataset.toggle;
        collapsed[id] = !collapsed[id];
        Store.set('apigee-urls-collapsed', collapsed);
        const card = toggle.closest('[data-sec-card]');
        $('.sec-body', card).style.display = collapsed[id] ? 'none' : '';
        $('.toggle-arrow', toggle).textContent = collapsed[id] ? '▸' : '▾';
        return;
      }

      const envLink = e.target.closest('[data-env-link]');
      if (envLink) {
        e.preventDefault();
        const url = envLink.getAttribute('href');
        if (url && url !== '#') window.open(url, '_blank', 'noopener');
        $$('tr[data-row]', view).forEach(tr => tr.classList.remove('row-hl'));
        $(`tr[data-row="${envLink.dataset.si}-${envLink.dataset.ri}"]`, view)?.classList.add('row-hl');
        return;
      }

      const cpUser = e.target.closest('[data-cp-user]');
      if (cpUser) { copyCell(SECTIONS[+cpUser.dataset.si].rows[+cpUser.dataset.ri].user, 'Usuario'); return; }

      const cpPass = e.target.closest('[data-cp-pass]');
      if (cpPass) { copyCell(SECTIONS[+cpPass.dataset.si].rows[+cpPass.dataset.ri].pass, 'Contraseña'); return; }
    });
  }

  App.register({
    id: 'apigee-urls',
    title: 'Apigee URLs',
    sub: 'enlaces y endpoints',
    group: 'Principal',
    keywords: 'apigee url enlace endpoint hub credentials password usuario fleet manager',
    render(view) { renderPage(view); },
  });
})();
