'use strict';
(function () {

  /* ══════════════════════════════════════════
     Helpers compartidos (generación)
     ══════════════════════════════════════════ */

  const PERFILES = [
    { nombre: 'Nombre', C: 'codigo', ST: 'estado', L: 'localidad', O: 'organizacion', OU: 'unidad', E: 'mail' },
    { nombre: 'Nombre', C: 'codigo', ST: 'estado', L: 'localidad', O: 'organizacion', OU: 'unidad', E: 'mail' },
    { nombre: 'Personalizado', C: '', ST: '', L: '', O: '', OU: '', E: '' },
  ];
  const CAMPOS = [['C', 'C (país)'], ['ST', 'ST (estado/provincia)'], ['L', 'L (localidad)'], ['O', 'O (organización)'], ['OU', 'OU (unidad)'], ['E', 'emailAddress (opcional)']];

  async function genKey(bits) {
    const subtle = window.crypto && window.crypto.subtle;
    if (subtle) {
      try {
        const kp = await subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
        const der = new Uint8Array(await subtle.exportKey('pkcs8', kp.privateKey));
        let s = '';
        for (const b of der) s += String.fromCharCode(b);
        const priv = forge.pki.privateKeyFromAsn1(forge.asn1.fromDer(s));
        return { privateKey: priv, publicKey: forge.pki.setRsaPublicKey(priv.n, priv.e) };
      } catch (e) { }
    }
    return forge.pki.rsa.generateKeyPair({ bits, e: 0x10001 });
  }

  async function makeCert(cn, sans, f, bits, years) {
    const keys = await genKey(bits);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(15));
    const now = new Date(Date.now() - 5 * 60000);
    cert.validity.notBefore = now;
    const end = new Date(now);
    end.setFullYear(end.getFullYear() + years);
    cert.validity.notAfter = end;
    const attrs = [
      { shortName: 'C', value: f.C }, { shortName: 'ST', value: f.ST }, { shortName: 'L', value: f.L },
      { shortName: 'O', value: f.O }, { shortName: 'OU', value: f.OU }, { shortName: 'CN', value: cn },
    ].filter(a => a.value);
    if (f.E) attrs.push({ name: 'emailAddress', value: f.E });
    cert.setSubject(attrs);
    cert.setIssuer(attrs);
    const altNames = sans.map(s => ({ type: 2, value: s }));
    cert.setExtensions([
      { name: 'basicConstraints', cA: false, critical: true },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
      { name: 'extKeyUsage', serverAuth: true, clientAuth: true },
      { name: 'subjectAltName', altNames },
      { name: 'subjectKeyIdentifier' },
    ]);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    return { cn, sans, cert, key: keys.privateKey };
  }

  function makeP12(entries, password) {
    const A = forge.asn1;
    let all = null;
    for (const e of entries) {
      const p = forge.pkcs12.toPkcs12Asn1(e.key, [e.cert], password, { algorithm: '3des', friendlyName: e.cn, generateLocalKeyId: true });
      if (!all) { all = p; continue; }
      const getSeq = pfx => { const octet = pfx.value[1].value[1].value[0]; return { octet, seq: A.fromDer(octet.value) }; };
      const a = getSeq(all), b = getSeq(p);
      a.seq.value.push(...b.seq.value);
      a.octet.value = A.toDer(a.seq).getBytes();
    }
    if (password !== null) {
      const authSafeBytes = all.value[1].value[1].value[0].value;
      const salt = forge.random.getBytesSync(8), count = 2048;
      const macKey = forge.pkcs12.generateKey(password, forge.util.createBuffer(salt), 3, count, 20);
      const mac = forge.hmac.create();
      mac.start('sha1', macKey);
      mac.update(authSafeBytes);
      all.value[2] = A.create(A.Class.UNIVERSAL, A.Type.SEQUENCE, true, [
        A.create(A.Class.UNIVERSAL, A.Type.SEQUENCE, true, [
          A.create(A.Class.UNIVERSAL, A.Type.SEQUENCE, true, [
            A.create(A.Class.UNIVERSAL, A.Type.OID, false, A.oidToDer(forge.pki.oids.sha1).getBytes()),
            A.create(A.Class.UNIVERSAL, A.Type.NULL, false, '')]),
          A.create(A.Class.UNIVERSAL, A.Type.OCTETSTRING, false, mac.digest().getBytes())]),
        A.create(A.Class.UNIVERSAL, A.Type.OCTETSTRING, false, salt),
        A.create(A.Class.UNIVERSAL, A.Type.INTEGER, false, A.integerToDer(count).getBytes())]);
    }
    return A.toDer(all).getBytes();
  }

  function makeJks(entries, password) {
    const sha1 = s => { const m = forge.md.sha1.create(); m.update(s); return m.digest().getBytes(); };
    let pw = '';
    for (const ch of password) { const c = ch.charCodeAt(0); pw += String.fromCharCode(c >> 8, c & 255); }
    const u32 = n => String.fromCharCode((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
    const u16 = n => String.fromCharCode((n >> 8) & 255, n & 255);
    const utf = s => { const b = forge.util.encodeUtf8(s); return u16(b.length) + b; };
    const u64 = n => u32(Math.floor(n / 4294967296)) + u32(n >>> 0);
    const A = forge.asn1;
    let out = u32(0xFEEDFEED) + u32(2) + u32(entries.length);
    const now = Date.now();
    for (const e of entries) {
      const plain = A.toDer(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(e.key))).getBytes();
      const salt = forge.random.getBytesSync(20);
      let digest = salt, enc = '';
      for (let i = 0; i < plain.length; i += 20) {
        digest = sha1(pw + digest);
        for (let j = 0; j < 20 && i + j < plain.length; j++) enc += String.fromCharCode(plain.charCodeAt(i + j) ^ digest.charCodeAt(j));
      }
      const prot = salt + enc + sha1(pw + plain);
      const epki = A.toDer(A.create(A.Class.UNIVERSAL, A.Type.SEQUENCE, true, [
        A.create(A.Class.UNIVERSAL, A.Type.SEQUENCE, true, [
          A.create(A.Class.UNIVERSAL, A.Type.OID, false, A.oidToDer('1.3.6.1.4.1.42.2.17.1.1').getBytes()),
          A.create(A.Class.UNIVERSAL, A.Type.NULL, false, '')]),
        A.create(A.Class.UNIVERSAL, A.Type.OCTETSTRING, false, prot)])).getBytes();
      const certDer = A.toDer(forge.pki.certificateToAsn1(e.cert)).getBytes();
      out += u32(1) + utf(e.cn.toLowerCase()) + u64(now) + u32(epki.length) + epki + u32(1) + utf('X.509') + u32(certDer.length) + certDer;
    }
    return out + sha1(pw + 'Mighty Aphrodite' + out);
  }

  function makeCsr(e) {
    const csr = forge.pki.createCertificationRequest();
    csr.publicKey = forge.pki.setRsaPublicKey(e.key.n, e.key.e);
    csr.setSubject(e.cert.subject.attributes.map(a => ({ type: a.type, value: a.value })));
    const altNames = e.sans.map(s => ({ type: 2, value: s }));
    csr.setAttributes([{ name: 'extensionRequest', extensions: [{ name: 'subjectAltName', altNames }] }]);
    csr.sign(e.key, forge.md.sha256.create());
    return forge.pki.certificationRequestToPem(csr);
  }

  const toBytes = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
  const safe = cn => cn.replace(/\*/g, 'wildcard').replace(/[\\/:?"<>|]/g, '_');
  const wait = ms => new Promise(r => setTimeout(r, ms));

  function randomPass(len) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%&*-_';
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, b => chars[b % chars.length]).join('');
  }

  /* ══════════════════════════════════════════
     Tab 1: Generar certificados
     ══════════════════════════════════════════ */

  function tabGenerar(v) {
    if (!window.forge || !window.JSZip) {
      v.innerHTML = '<div class="msg err">No se han cargado forge.min.js o jszip.min.js (carpeta js/vendor).</div>';
      return;
    }
    Object.assign(PERFILES[2], Store.get('certgen-custom', {}));
    let actual = Store.get('certgen-perfil', 0);

    v.innerHTML = `
      <p class="nt">RSA · SHA-256 · SAN = CN</p>
      <div class="grid2">
        <div class="card">
          <div class="card-head"><h3>Dominios, uno por línea</h3><span class="muted small" data-count>0 dominios</span></div>
          <textarea data-hosts class="mono" rows="9" spellcheck="false" placeholder="api.ejemplo.com&#10;*.ejemplo.com (ejemplo.com)"></textarea>
          <p class="muted small" style="margin-top:6px">CN = primer SAN. Para añadir un SAN extra: <code>*.ejemplo.com (ejemplo.com)</code></p>
        </div>
        <div class="card">
          <div class="card-head"><h3>Subject</h3></div>
          <div class="row wrap" style="margin-bottom:12px">${PERFILES.map((p, i) => `<label class="check"><input type="radio" name="perfil" value="${i}"> ${esc(p.nombre)}</label>`).join('')}</div>
          <div class="form">${CAMPOS.map(([k, l]) => `<label class="field"><span>${l}</span><input data-c="${k}" class="mono"></label>`).join('')}</div>
          <div class="muted small" data-pinfo></div>
        </div>
      </div>
      <div class="grid2" style="margin-top:16px">
        <div class="card">
          <div class="card-head"><h3>Longitud de clave RSA</h3></div>
          <div class="row wrap" style="gap:12px">
            <label class="check"><input type="radio" name="keybits" value="2048" checked> 2048 bits</label>
            <label class="check"><input type="radio" name="keybits" value="4096"> 4096 bits</label>
          </div>
          <p class="muted small" style="margin-top:8px">Claves más largas son más seguras pero la generación es más lenta.</p>
        </div>
        <div class="card">
          <div class="card-head"><h3>Duración del certificado</h3></div>
          <div class="row wrap" style="gap:8px;align-items:center">
            <input data-years type="number" class="mono" value="10" min="1" max="30" style="width:80px">
            <span>años</span>
          </div>
          <p class="muted small" style="margin-top:8px">Validez desde la fecha actual (1–30 años).</p>
        </div>
      </div>
      <div class="card" style="margin-top:16px">
        <div class="card-head"><h3>Exportar</h3></div>
        <div class="stack" style="gap:6px">
          <label class="check"><input type="checkbox" data-o="p12" checked> keystore .p12 con todos (sin contraseña)</label>
          <label class="check"><input type="checkbox" data-o="jks"> keystore .jks con todos</label>
          <label class="field hidden" data-jksbox style="max-width:320px;margin:0 0 0 22px"><span>contraseña del .jks (vacía = sin contraseña)</span><input data-jkspw class="mono"></label>
          <label class="check"><input type="checkbox" data-o="files"> ficheros por dominio (.p12, .crt, .key, .csr y .jks si está marcado)</label>
        </div>
        <p class="muted small" style="margin-top:10px">Con una sola opción de keystore se descarga ese fichero directamente. Con varias, un ZIP con una carpeta con el nombre del CN.</p>
        <button class="btn primary" type="button" data-go>Generar y descargar</button>
        <div data-log class="out wrap mono small" style="margin-top:12px;max-height:240px"></div>
      </div>`;

    const q = s => $(s, v);
    const logEl = q('[data-log]');
    const log = (m, c) => { const d = document.createElement('div'); if (c) d.className = c; d.textContent = m; logEl.append(d); logEl.scrollTop = 1e9; };
    function parseHosts() {
      const seen = new Set();
      const result = [];
      for (let line of q('[data-hosts]').value.split(/\r?\n/)) {
        line = line.trim();
        if (!line || line.startsWith('#')) continue;
        const m = line.match(/^([^\s(]+)\s*(?:\(([^)]+)\))?\s*$/);
        if (!m) continue;
        const cn = m[1];
        if (seen.has(cn)) continue;
        seen.add(cn);
        const sans = [cn];
        if (m[2]) {
          const extra = m[2].trim();
          if (extra && extra !== cn) sans.push(extra);
        }
        result.push({ cn, sans });
      }
      return result;
    }

    function cargar(i) {
      actual = i;
      Store.set('certgen-perfil', i);
      $$('input[name=perfil]', v).forEach(r => { r.checked = +r.value === i; });
      CAMPOS.forEach(([k]) => { const el = q(`[data-c="${k}"]`); el.value = PERFILES[i][k] || ''; el.readOnly = i !== 2; });
      q('[data-pinfo]').textContent = i === 2 ? 'Rellena los campos, se guardan en este navegador.' : 'Valores fijos. Elige «Personalizado» para usar otros.';
    }
    CAMPOS.forEach(([k]) => q(`[data-c="${k}"]`).addEventListener('input', e => {
      if (actual !== 2) return;
      PERFILES[2][k] = e.target.value;
      const { nombre, ...datos } = PERFILES[2];
      Store.set('certgen-custom', datos);
    }));
    $$('input[name=perfil]', v).forEach(r => r.addEventListener('change', () => cargar(+r.value)));
    cargar(actual);

    q('[data-o="jks"]').onchange = e => q('[data-jksbox]').classList.toggle('hidden', !e.target.checked);
    q('[data-hosts]').addEventListener('input', () => { const n = parseHosts().length; q('[data-count]').textContent = n + ' dominio' + (n === 1 ? '' : 's'); });

    function descargar(name, data, type) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.textContent = 'descargar ' + name + ' (si no se ha descargado solo)';
      a.style.display = 'block';
      logEl.append(a);
      a.click();
    }

    q('[data-go]').onclick = async () => {
      const hosts = parseHosts();
      logEl.textContent = '';
      if (!hosts.length) { log('Introduce al menos un dominio.', 'err'); return; }
      const wantP12 = q('[data-o="p12"]').checked, wantJks = q('[data-o="jks"]').checked, wantFiles = q('[data-o="files"]').checked;
      if (!wantP12 && !wantJks && !wantFiles) { log('Marca al menos una opción de exportación.', 'err'); return; }
      const f = {};
      CAMPOS.forEach(([k]) => { f[k] = q(`[data-c="${k}"]`).value.trim(); });
      if (!f.C || !f.O) { log('Rellena al menos C y O.', 'err'); return; }
      const jksPw = q('[data-jkspw]').value;
      const bits = +($$('input[name=keybits]', v).find(r => r.checked) || {}).value || 2048;
      const years = Math.max(1, Math.min(30, parseInt(q('[data-years]').value, 10) || 10));
      const btn = q('[data-go]');
      btn.disabled = true;
      try {
        const entries = [];
        log('RSA ' + bits + ' bits · validez ' + years + ' año(s)');
        for (const h of hosts) {
          entries.push(await makeCert(h.cn, h.sans, f, bits, years));
          const sanInfo = h.sans.length > 1 ? '  SAN: ' + h.sans.join(', ') : '';
          log('ok  ' + h.cn + sanInfo);
          await wait(0);
        }
        const base = safe(hosts[0].cn) + (hosts.length > 1 ? '_y_' + (hosts.length - 1) + '_mas' : '');
        const nOpts = [wantP12, wantJks, wantFiles].filter(Boolean).length;
        if (nOpts === 1 && wantP12) descargar(base + '.p12', toBytes(makeP12(entries, '')), 'application/x-pkcs12');
        else if (nOpts === 1 && wantJks) descargar(base + '.jks', toBytes(makeJks(entries, jksPw)));
        else {
          const zip = new JSZip();
          const dir = zip.folder(base);
          if (wantP12) dir.file(base + '.p12', toBytes(makeP12(entries, '')));
          if (wantJks) dir.file(base + '.jks', toBytes(makeJks(entries, jksPw)));
          if (wantFiles) for (const e of entries) {
            const b = safe(e.cn);
            const d = entries.length > 1 ? dir.folder(b) : dir;
            d.file(b + '.p12', toBytes(makeP12([e], '')));
            if (wantJks) d.file(b + '.jks', toBytes(makeJks([e], jksPw)));
            d.file(b + '.crt', forge.pki.certificateToPem(e.cert));
            d.file(b + '.key', forge.pki.privateKeyInfoToPem(forge.pki.wrapRsaPrivateKey(forge.pki.privateKeyToAsn1(e.key))));
            d.file(b + '.csr', makeCsr(e));
          }
          descargar(base + '.zip', await zip.generateAsync({ type: 'blob' }), 'application/zip');
        }
        log('Listo: ' + entries.length + ' certificado(s). En KSE: Archivo > Abrir' + (wantJks && jksPw ? ' (contraseña del .jks: la que has puesto).' : ' y deja la contraseña en blanco.'), 'ok');
      } catch (err) {
        log('Error: ' + err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    };
    q('[data-hosts]').focus();
  }

  /* ══════════════════════════════════════════
     Tab 2: Decodificar CSR / certificados
     ══════════════════════════════════════════ */

  function tabDecodificar(v) {
    v.innerHTML = `
      <div class="card">
        <div class="card-head"><h3>CSR, certificado o cadena (PEM)</h3>
          <div class="row"><label class="btn small">Abrir archivo (.pem .crt .cer .csr .der)<input type="file" data-file hidden></label><button class="btn small ghost" type="button" data-clear>Limpiar</button></div></div>
        <textarea data-in class="mono" rows="10" spellcheck="false" placeholder="-----BEGIN CERTIFICATE REQUEST-----&#10;…&#10;-----END CERTIFICATE REQUEST-----"></textarea>
        <details><summary>Comprobar que una clave privada corresponde a estos certificados/CSR</summary>
          <p class="muted small">Útil antes de subir un keystore a Apigee. La clave no sale de tu navegador.</p>
          <textarea data-key class="mono" rows="5" spellcheck="false" placeholder="-----BEGIN PRIVATE KEY-----"></textarea>
          <div data-keyres class="msg"></div>
        </details>
      </div>
      <div data-out></div>`;
    const inp = $('[data-in]', v), out = $('[data-out]', v), keyTa = $('[data-key]', v);
    let items = [];
    let derFromFile = null;

    const row = (k, val, mono) => val ? `<tr><th>${k}</th><td class="${mono ? 'mono' : ''}">${val}</td></tr>` : '';
    const dnTable = arr => arr.length ? arr.map(a => `<code>${esc(a.name)}</code>=${esc(a.value)}`).join('<br>') : '<span class="muted">(vacío)</span>';

    function validity(c) {
      const now = Date.now();
      const days = Math.floor((c.notAfter - now) / 86400000);
      let b;
      if (c.notBefore > now) b = '<span class="badge warn">aún no válido</span>';
      else if (days < 0) b = `<span class="badge err">caducado hace ${-days} días</span>`;
      else if (days < 30) b = `<span class="badge warn">caduca en ${days} días</span>`;
      else b = `<span class="badge ok">válido · ${days} días restantes</span>`;
      return `${UI.fmtDate(c.notBefore)} → ${UI.fmtDate(c.notAfter)} ${b}`;
    }

    function renderItem(it, idx) {
      if (it.error) return `<div class="card"><div class="msg err">Bloque ${idx + 1} (${esc(it.type)}): ${esc(it.error)}</div></div>`;
      const c = it.data;
      const san = c.extensions.find(e => e.oid === '2.5.29.17');
      const others = c.extensions.filter(e => e.oid !== '2.5.29.17');
      const isCa = c.kind === 'cert' && /CA: Sí/.test((c.extensions.find(e => e.oid === '2.5.29.19') || {}).value || '');
      const selfSigned = c.kind === 'cert' && X509.nameStr(c.issuer) === X509.nameStr(c.subject);
      const title = c.kind === 'csr' ? 'CSR' : `Certificado ${items.length > 1 ? '#' + (idx + 1) : ''}`;
      return `<div class="card cert-card">
        <div class="card-head"><h3>${title} <span class="badge accent">${esc(X509.cn(c.subject) || X509.nameStr(c.subject) || '(sin CN)')}</span>
          ${isCa ? '<span class="badge violet">CA</span>' : ''}${selfSigned ? '<span class="badge warn">autofirmado</span>' : ''}</h3>
          <button class="btn small" type="button" data-pem="${idx}">Copiar PEM en una línea</button></div>
        <table class="kv">
          ${row('Sujeto', dnTable(c.subject))}
          ${row('DN (una línea)', esc(X509.nameStr(c.subject)), true)}
          ${c.kind === 'cert' ? row('Emisor', esc(X509.nameStr(c.issuer))) : ''}
          ${c.kind === 'cert' ? row('Validez', validity(c)) : ''}
          ${c.kind === 'cert' ? row('Número de serie', esc(c.serial.toUpperCase().match(/.{1,2}/g).join(':')), true) : ''}
          ${row('Clave pública', esc(X509.keyDesc(c.spki)))}
          ${row('Algoritmo de firma', esc(c.sigAlg))}
          ${row('Subject Alternative Names', san ? esc(san.value).replace(/\n/g, '<br>') : '<span class="muted">ninguno</span>')}
          ${others.map(e => row(esc(e.name) + (e.critical ? ' <span class="tag">crítica</span>' : ''), esc(e.value).replace(/\n/g, '<br>'), /Identifier|Hex/.test(e.name))).join('')}
          ${(c.attributes || []).map(a => row(esc(a.name), esc(a.value))).join('')}
          ${row('Versión', String(c.version))}
          <tr><th>Huellas</th><td class="mono small" data-fp="${idx}">calculando…</td></tr>
        </table></div>`;
    }

    async function fingerprints() {
      for (let i = 0; i < items.length; i++) {
        const it = items[i]; const cell = $(`[data-fp="${i}"]`, out); if (!cell || it.error) continue;
        try {
          const s1 = await digestHex('SHA-1', it.data.der), s2 = await digestHex('SHA-256', it.data.der);
          const spki = await digestHex('SHA-256', it.data.spki.der);
          cell.innerHTML = `SHA-1: ${Hex.from(s1, ':').toUpperCase()}<br>SHA-256: ${Hex.from(s2, ':').toUpperCase()}<br><span class="muted">SPKI SHA-256 (pin): ${B64.fromBytes(spki)}</span>`;
        } catch (e) { cell.textContent = e.message; }
      }
    }

    function chainInfo() {
      const certs = items.filter(i => !i.error && i.data.kind === 'cert');
      if (certs.length < 2) return '';
      const lines = [];
      for (let i = 0; i < certs.length - 1; i++) {
        const ok = X509.nameStr(certs[i].data.issuer) === X509.nameStr(certs[i + 1].data.subject);
        lines.push(`<div>${ok ? 'ok' : 'MAL'} #${i + 1} <b>${esc(X509.cn(certs[i].data.subject))}</b> ${ok ? 'emitido por' : 'NO está emitido por'} #${i + 2} <b>${esc(X509.cn(certs[i + 1].data.subject))}</b></div>`);
      }
      const bad = lines.some(l => l.startsWith('<div>MAL'));
      return `<div class="msg ${bad ? 'warn' : 'ok'}" style="margin:0 0 16px"><b>Cadena de ${certs.length} certificados</b> (orden esperado: hoja → intermedios → raíz)${lines.join('')}</div>`;
    }

    function checkKey() {
      const res = $('[data-keyres]', v);
      res.className = 'msg'; res.textContent = '';
      const t = keyTa.value.trim(); if (!t) return;
      const blk = PEM.blocks(t).find(b => /PRIVATE KEY/.test(b.type));
      if (!blk) { res.className = 'msg err'; res.textContent = 'No se encontró ninguna clave privada PEM.'; return; }
      try {
        const pk = X509.privateKeyPublic(blk);
        const valid = items.filter(i => !i.error);
        if (!valid.length) { res.className = 'msg info'; res.textContent = `Clave ${pk.type} leída. Pega arriba un certificado o CSR para compararla.`; return; }
        const match = valid.map((it, i) => {
          const s = it.data.spki;
          const ok = pk.type === 'RSA' ? s.modulus === pk.modulus : s.point === pk.point;
          return { i, ok, name: X509.cn(it.data.subject) || (it.data.kind === 'csr' ? 'CSR' : '#' + (i + 1)) };
        });
        const any = match.find(m => m.ok);
        res.className = 'msg ' + (any ? 'ok' : 'err');
        res.innerHTML = any ? `La clave privada corresponde a: <b>${esc(any.name)}</b>` : 'La clave privada NO corresponde a ninguno de los certificados/CSR.';
      } catch (e) { res.className = 'msg err'; res.textContent = e.message; }
    }

    function run() {
      items = [];
      const blocks = PEM.blocks(inp.value).filter(b => ['CERTIFICATE', 'CERTIFICATE REQUEST', 'NEW CERTIFICATE REQUEST', 'TRUSTED CERTIFICATE'].includes(b.type));
      if (derFromFile && !inp.value.trim()) {
        try { items.push({ type: 'DER', data: X509.decodeCert(derFromFile) }); }
        catch (e) { try { items.push({ type: 'DER', data: X509.decodeCsr(derFromFile) }); } catch (e2) { items.push({ type: 'DER', error: 'No es un certificado ni un CSR en DER válido.' }); } }
      }
      blocks.forEach(b => {
        try { items.push({ type: b.type, body: b.body, data: b.type.includes('REQUEST') ? X509.decodeCsr(b.der()) : X509.decodeCert(b.der()) }); }
        catch (e) { items.push({ type: b.type, error: e.message }); }
      });
      if (!items.length) {
        const other = PEM.blocks(inp.value);
        out.innerHTML = inp.value.trim()
          ? `<div class="msg ${other.length ? 'warn' : 'err'}">${other.length ? `Se encontró un bloque «${esc(other[0].type)}». Esta herramienta decodifica CERTIFICATE y CERTIFICATE REQUEST.` : 'No se encontró ningún bloque PEM válido.'}</div>`
          : '';
        checkKey(); return;
      }
      out.innerHTML = chainInfo() + items.map(renderItem).join('');
      fingerprints(); checkKey();
    }
    out.addEventListener('click', e => {
      const b = e.target.closest('[data-pem]'); if (!b) return;
      const it = items[+b.dataset.pem]; UI.copy(it.body || B64.fromBytes(it.data.der));
    });
    inp.addEventListener('input', debounce(() => { derFromFile = null; run(); }, 200));
    keyTa.addEventListener('input', debounce(checkKey, 200));
    $('[data-clear]', v).onclick = () => { inp.value = ''; keyTa.value = ''; derFromFile = null; run(); };
    $('[data-file]', v).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      const bytes = new Uint8Array(await readFileAs(f));
      const text = new TextDecoder('latin1').decode(bytes);
      if (text.includes('-----BEGIN')) { inp.value = text; derFromFile = null; }
      else { inp.value = ''; derFromFile = bytes; }
      run(); e.target.value = '';
    };
    inp.focus();
  }

  /* ══════════════════════════════════════════
     Tab 3: Cifrar clave privada
     ══════════════════════════════════════════ */

  function tabCifrar(v) {
    if (!window.forge) {
      v.innerHTML = '<div class="msg err">No se ha cargado forge.min.js (carpeta js/vendor).</div>';
      return;
    }
    v.innerHTML = `
      <div class="grid2">
        <div class="card">
          <div class="card-head"><h3>Clave privada (PEM)</h3></div>
          <textarea data-priv class="mono" rows="10" spellcheck="false" placeholder="-----BEGIN PRIVATE KEY-----&#10;…&#10;-----END PRIVATE KEY-----"></textarea>
        </div>
        <div class="card">
          <div class="card-head"><h3>Certificado (PEM, opcional)</h3></div>
          <textarea data-cert class="mono" rows="10" spellcheck="false" placeholder="-----BEGIN CERTIFICATE-----&#10;…&#10;Pega el certificado para verificar que la clave corresponde"></textarea>
          <div data-match class="msg"></div>
        </div>
      </div>
      <div class="card" style="margin-top:16px">
        <div class="card-head"><h3>Contraseña de cifrado</h3></div>
        <div class="row wrap" style="gap:8px;align-items:end">
          <label class="field" style="margin-bottom:0;flex:1;max-width:360px"><span>Contraseña</span><input data-pw class="mono" type="text" placeholder="Escribe o genera una"></label>
          <button class="btn small" type="button" data-rnd>Generar aleatoria</button>
          <button class="btn small ghost" type="button" data-cpw>Copiar</button>
        </div>
        <div class="row wrap" style="gap:12px;margin-top:12px">
          <span class="muted small">Algoritmo:</span>
          <label class="check"><input type="radio" name="encalg" value="aes256" checked> AES-256</label>
          <label class="check"><input type="radio" name="encalg" value="3des"> 3DES</label>
        </div>
        <button class="btn primary" type="button" data-enc style="margin-top:16px">Cifrar clave privada</button>
      </div>
      <div class="card" style="margin-top:16px">
        <div class="card-head"><h3>Resultado</h3><div class="row"><button class="btn small primary" type="button" data-copy>Copiar</button><button class="btn small" type="button" data-dl>Descargar .key</button></div></div>
        <pre data-out class="out wrap mono" style="min-height:80px"></pre>
        <div data-err class="msg"></div>
      </div>`;

    const privTa = $('[data-priv]', v), certTa = $('[data-cert]', v);
    const pwIn = $('[data-pw]', v), outEl = $('[data-out]', v);
    const matchEl = $('[data-match]', v), errEl = $('[data-err]', v);

    function checkMatch() {
      matchEl.className = 'msg'; matchEl.textContent = '';
      const kt = privTa.value.trim(), ct = certTa.value.trim();
      if (!kt || !ct) return;
      try {
        const keyBlk = PEM.blocks(kt).find(b => /PRIVATE KEY/.test(b.type));
        const certBlk = PEM.blocks(ct).find(b => b.type === 'CERTIFICATE');
        if (!keyBlk || !certBlk) return;
        const pk = X509.privateKeyPublic(keyBlk);
        const cert = X509.decodeCert(certBlk.der());
        const s = cert.spki;
        const ok = pk.type === 'RSA' ? s.modulus === pk.modulus : s.point === pk.point;
        matchEl.className = 'msg ' + (ok ? 'ok' : 'err');
        matchEl.textContent = ok ? 'La clave privada corresponde al certificado.' : 'La clave privada NO corresponde al certificado.';
      } catch (e) { matchEl.className = 'msg err'; matchEl.textContent = e.message; }
    }

    privTa.addEventListener('input', debounce(checkMatch, 200));
    certTa.addEventListener('input', debounce(checkMatch, 200));

    $('[data-rnd]', v).onclick = () => { pwIn.value = randomPass(24); };
    $('[data-cpw]', v).onclick = () => UI.copy(pwIn.value, 'Contraseña copiada');

    $('[data-enc]', v).onclick = () => {
      errEl.className = 'msg'; errEl.textContent = '';
      outEl.textContent = '';
      const kt = privTa.value.trim();
      const pw = pwIn.value;
      if (!kt) { errEl.className = 'msg err'; errEl.textContent = 'Pega una clave privada PEM.'; return; }
      if (!pw) { errEl.className = 'msg err'; errEl.textContent = 'Introduce una contraseña.'; return; }
      try {
        const blk = PEM.blocks(kt).find(b => /PRIVATE KEY/.test(b.type));
        if (!blk) throw new Error('No se encontró ninguna clave privada PEM.');
        if (blk.encrypted) throw new Error('La clave ya está cifrada.');
        const alg = ($$('input[name=encalg]', v).find(r => r.checked) || {}).value || 'aes256';
        let forgeKey;
        if (blk.type === 'RSA PRIVATE KEY') {
          forgeKey = forge.pki.privateKeyFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(blk.der())));
        } else {
          const asn = forge.asn1.fromDer(forge.util.createBuffer(blk.der()));
          forgeKey = forge.pki.privateKeyFromAsn1(asn);
        }
        const encPem = forge.pki.encryptRsaPrivateKey(forgeKey, pw, { algorithm: alg });
        outEl.textContent = encPem;
        errEl.className = 'msg ok';
        errEl.textContent = `Clave cifrada con ${alg.toUpperCase()}.`;
      } catch (e) {
        errEl.className = 'msg err';
        errEl.textContent = 'Error: ' + e.message;
      }
    };

    $('[data-copy]', v).onclick = () => UI.copy(outEl.textContent);
    $('[data-dl]', v).onclick = () => {
      const t = outEl.textContent;
      if (!t) { UI.toast('No hay resultado', 'warn'); return; }
      UI.download('encrypted-key.key', t, 'application/x-pem-file');
    };
  }

  /* ══════════════════════════════════════════
     Registro unificado
     ══════════════════════════════════════════ */

  App.register({
    id: 'certs',
    title: 'Certificados',
    sub: 'generar · decodificar · cifrar clave',
    group: 'Herramientas',
    keywords: 'certificado csr x509 kse keystore p12 jks autofirmado clave privada cifrar encriptar decrypt pem der',
    render(view) {
      view.innerHTML = `
        <div class="tabs">
          <button type="button" data-tab="generar">Generar</button>
          <button type="button" data-tab="decodificar">Decodificar</button>
          <button type="button" data-tab="cifrar">Cifrar clave</button>
        </div>
        <div data-pane></div>`;
      let pane = $('[data-pane]', view);
      const show = t => {
        Store.set('certs-tab', t);
        $$('.tabs button', view).forEach(b => b.classList.toggle('active', b.dataset.tab === t));
        const p = pane.cloneNode(false);
        pane.replaceWith(p);
        pane = p;
        if (t === 'decodificar') tabDecodificar(p);
        else if (t === 'cifrar') tabCifrar(p);
        else tabGenerar(p);
      };
      $$('.tabs button', view).forEach(b => { b.onclick = () => show(b.dataset.tab); });
      show(Store.get('certs-tab', 'generar'));
    },
  });
})();
