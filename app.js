'use strict';
/* IroDeck. Sin imágenes de cartas, sin precios, sin cuentas y sin rastreo. */
const API = 'https://api.tcgdex.net/v2';
const $ = (s, e = document) => e.querySelector(s), vista = $('#vista');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const lista = x => x == null ? [] : Array.isArray(x) ? x : [x];
const porNumero = (a, b) => String(a.num).localeCompare(String(b.num), 'es', { numeric: true });
const setDe = id => id.slice(0, id.lastIndexOf('-'));
const S = new Map(SETS.map(([id, es, en, serie, fecha, total, cod], i) => [id, { id, es, en, serie, fecha, total, cod, i }]));
let avisoT;
const aviso = (t, ms = 3500) => { const e = $('#aviso'); e.textContent = t; e.hidden = false; clearTimeout(avisoT); avisoT = setTimeout(() => e.hidden = true, ms); };

/* ---------- guardado: si falla, siempre se avisa ---------- */
const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { aviso('No se ha podido guardar en este dispositivo. Haz una copia de seguridad.', 8000); return false; } };
// tengo: { "idCarta|version": 1 }. La versión «1» significa «la tengo, sin decir cuál». No cambiar este formato.
let tengo = leer('iro.tengo', {}), sigo = leer('iro.sigo', {}), porId = new Map();
const indexar = () => { porId = new Map(); for (const k in tengo) { const i = k.indexOf('|'), id = k.slice(0, i); (porId.get(id) || porId.set(id, new Set()).get(id)).add(k.slice(i + 1)); } };
const versiones = id => porId.get(id) || new Set();
function marcar(id, v, si) {
  const k = `${id}|${v}`, antes = tengo[k];
  if (si) tengo[k] = 1; else delete tengo[k];
  if (!guardar('iro.tengo', tengo)) { if (antes) tengo[k] = 1; else delete tengo[k]; indexar(); return false; }
  indexar(); return true;
}
indexar();

/* ---------- datos: red con límite de tiempo y copia para usar sin conexión ---------- */
const caja = () => 'caches' in window && isSecureContext ? caches.open('iro-datos').catch(() => null) : Promise.resolve(null);
async function pedir(ruta, primeroCopia) {
  const url = API + ruta, c = await caja(), copia = async () => { const r = await c?.match(url); return r ? r.json() : null; };
  if (primeroCopia) { const d = await copia(); if (d) return d; }
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    c?.put(url, r.clone()).catch(() => { });
    return await r.json();
  } catch (e) { const d = await copia(); if (d) return d; throw e; }
}
async function cargar(tipo, id) {
  const de = l => tipo === 'set' ? pedir(`/${l}/sets/${encodeURIComponent(id)}`).then(x => lista(x.cards)) : pedir(`/${l}/cards?dexId=eq:${id}`).then(lista);
  const [en, es] = await Promise.all([de('en'), de('es').catch(() => [])]), local = new Map(es.map(c => [c.id, c.name]));
  const l = en.filter(c => S.has(setDe(c.id))).map(c => ({ id: c.id, num: c.localId, en: c.name, es: local.get(c.id) || c.name, set: S.get(setDe(c.id)) }));
  return l.sort((a, b) => a.set.i - b.set.i || porNumero(a, b));
}
const TIPO = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse', lenticular: 'Lenticular' };
const PALABRA = { '1st-edition': '1.ª edición', unlimited: 'ilimitada', shadowless: 'sin sombra', 'set-logo': 'sello de la expansión', staff: 'Staff' };
const palabra = s => PALABRA[s] || String(s).replace(/-/g, ' ');
function variantes(d) {
  let v = lista(d.variants_detailed); if (!v.length) v = Object.entries(d.variants || {}).filter(([k, x]) => x && TIPO[k]).map(([type]) => ({ type }));
  v = v.filter(x => x.size !== 'jumbo'); if (!v.length) v = [{ type: 'normal' }];
  const n = {};
  return v.map(x => {
    const k = [x.type, x.subtype, ...lista(x.stamp).slice().sort(), x.foil].filter(Boolean).join('+'); n[k] = (n[k] || 0) + 1;
    return { k: n[k] > 1 ? `${k}#${n[k]}` : k, t: [TIPO[x.type] || palabra(x.type), ...[x.subtype, ...lista(x.stamp), x.foil].filter(Boolean).map(palabra)].join(', ') };
  });
}
// Una consulta por carta, de ocho en ocho. Devuelve cuántas han fallado
async function cargarVersiones(cartas, paso, sigue) {
  const cola = cartas.filter(c => !c.vs), total = cola.length; let hechas = 0, fallos = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let c; sigue() && (c = cola.shift());) { try { c.vs = variantes(await pedir(`/en/cards/${encodeURIComponent(c.id)}`, true)); } catch { fallos++; } paso(++hechas, total); }
  }));
  return fallos;
}

/* ---------- pantallas ---------- */
const barra = (n, t) => `<span class="barra" role="img" aria-label="${n} de ${t}"><i style="width:${t ? n / t * 100 : 0}%"></i></span>`;
const nombre = (tipo, id) => tipo === 'set' ? S.get(id)?.es : DEX.find(x => x[0] === +id)?.[1];
const cuenta = ids => ids.reduce((a, id) => a + (porId.has(id) ? 1 : 0), 0);
function pagInicio() {
  const l = Object.entries(sigo).map(([k, x]) => { const [tipo, id] = k.split(/:(.*)/s); return { k, tipo, id, t: nombre(tipo, id), n: cuenta(x.ids), total: x.ids.length }; }).filter(x => x.t);
  const sueltas = porId.size, otras = new Map(); // expansiones con marcas que aún no se han abierto aquí
  for (const id of porId.keys()) { const s = setDe(id); if (!sigo[`set:${s}`]) otras.set(s, (otras.get(s) || 0) + 1); }
  for (const [id, n] of otras) if (S.has(id)) l.push({ tipo: 'set', id, t: S.get(id).es, n, total: Math.max(n, S.get(id).total) });
  vista.innerHTML = `<h1>Mi colección</h1>${l.length ? `<ul class="filas">${l.map(x => `<li><a href="#/${x.tipo}/${encodeURIComponent(x.id)}"><b>${esc(x.t)}</b><span class="n">${x.n} de ${x.total}</span>${barra(x.n, x.total)}<small>${x.n === x.total ? 'Completa' : `Te faltan ${x.total - x.n}`}</small></a></li>`).join('')}</ul><p class="tenue">${sueltas} cartas distintas marcadas en total.</p>`
    : `<section class="vacio"><img src="icono.svg" alt="" width="112" height="112"><h2>¿Qué estás coleccionando?</h2><p>Elige una expansión o un Pokémon, marca las cartas que ya tienes y te diré cuáles te faltan.</p><a class="btn main" href="#/buscar">Empezar una colección</a></section>`}`;
}
function pagBuscar(modo) {
  const mon = modo === 'pokemon';
  vista.innerHTML = `<h1>Buscar</h1><div class="seg"><a href="#/buscar"${mon ? '' : ' aria-current="page"'}>Por expansión</a><a href="#/buscar/pokemon"${mon ? ' aria-current="page"' : ''}>Por Pokémon</a></div>
    <input type="search" id="q" aria-label="${mon ? 'Buscar Pokémon' : 'Buscar expansión'}" placeholder="${mon ? 'Nombre o número' : 'Nombre o código de la expansión'}" autocomplete="off"><ul class="filas" id="res"></ul><button class="btn" id="mas">Ver más</button>`;
  let n = 40;
  const pinta = () => {
    const q = norm($('#q').value.trim());
    const l = mon ? DEX.filter(([i, es, en]) => !q || String(i) === q || norm(`${es} ${en}`).includes(q)).map(([i, es]) => [`#/mon/${i}`, es, `N.º ${i}`])
      : [...S.values()].reverse().filter(s => !q || norm(`${s.es} ${s.en} ${s.cod} ${s.serie}`).includes(q)).map(s => [`#/set/${encodeURIComponent(s.id)}`, s.es, `${s.fecha.slice(0, 4)}, ${s.total} cartas${s.cod ? `, ${s.cod}` : ''}`]);
    $('#res').innerHTML = l.slice(0, n).map(([h, t, d]) => `<li><a href="${h}"><b>${esc(t)}</b><small>${esc(d)}</small></a></li>`).join('') || '<li class="nada">No hay resultados. Prueba con menos letras.</li>';
    $('#mas').hidden = l.length <= n;
  };
  $('#q').oninput = () => { n = 40; pinta(); }; $('#mas').onclick = () => { n += 40; pinta(); }; pinta();
}
async function pagColeccion(tipo, id, vigente) {
  const titulo = nombre(tipo, id), clave = `${tipo}:${id}`; if (!titulo) return pagBuscar();
  vista.innerHTML = `<a class="volver" href="#/">← Mi colección</a><h1>${esc(titulo)}</h1><p id="carga">Buscando sus cartas…</p>`;
  let cartas; try { cartas = await cargar(tipo, id); } catch (e) {
    if (vigente()) { $('#carga').innerHTML = 'No se han podido cargar las cartas. Comprueba la conexión. <button class="btn">Reintentar</button>'; $('#carga button').onclick = ruta; } return;
  }
  if (!vigente()) return;
  if (!cartas.length) return void ($('#carga').textContent = 'Todavía no hay cartas en el catálogo.');
  const st = { f: 'todas', v: !!leer('iro.versiones', {})[clave], n: 80, fallos: 0, q: '' };
  const seguir = () => { sigo[clave] = { ids: cartas.map(c => c.id) }; guardar('iro.sigo', sigo); };
  if (sigo[clave]) seguir(); // el catálogo puede haber crecido
  // En modo versiones faltan las versiones sin marcar; si no se han podido consultar, la carta cuenta como pendiente
  const falta = c => !st.v ? !porId.has(c.id) : !c.vs || c.vs.some(v => !versiones(c.id).has(v.k));
  vista.innerHTML = `<a class="volver" href="#/">← Mi colección</a><h1>${esc(titulo)}</h1><section class="panel" id="res"></section>
    <label class="interruptor"><input type="checkbox" id="ver"${st.v ? ' checked' : ''}><span><b>Contar cada versión</b><small>Normal, holo, reverse, primera edición y sellos</small></span></label>
    <div class="seg" id="filtro">${[['todas', 'Todas'], ['faltan', 'Me faltan'], ['tengo', 'Las tengo']].map(([k, t]) => `<button data-f="${k}">${t}</button>`).join('')}</div>
    <input type="search" id="q" aria-label="Filtrar por nombre o número" placeholder="Nombre o número de carta" autocomplete="off"><p id="estado" class="tenue" role="status" hidden></p><ul class="cartas" id="cartas"></ul><button class="btn" id="mas">Ver más</button>`;
  const resumen = () => {
    let n, t, listo = true;
    if (st.v) { const con = cartas.filter(c => c.vs); t = con.reduce((a, c) => a + c.vs.length, 0); n = con.reduce((a, c) => a + c.vs.filter(v => versiones(c.id).has(v.k)).length, 0); listo = con.length === cartas.length; }
    else { t = cartas.length; n = cuenta(cartas.map(c => c.id)); }
    const hecho = listo && n === t;
    $('#res').innerHTML = `<p class="cifra"><b>${n}</b> de ${t} ${st.v ? 'versiones' : 'cartas'}</p>${barra(n, t)}${hecho ? '<p class="bien">Colección completa. ¡Enhorabuena!</p>' : `<p>${listo ? `Te faltan ${t - n}.` : `Por consultar: ${cartas.filter(c => !c.vs).length}.`}</p><button class="btn main" id="copiar">Copiar lo que me falta</button>`}`;
    const b = $('#copiar'); if (b) b.onclick = copiarFaltan;
  };
  const fila = c => {
    const mias = versiones(c.id), una = mias.size > 0;
    return `<li data-id="${esc(c.id)}" class="${falta(c) ? '' : 'si'}"><span class="num">${esc(c.num)}</span><span class="nom"><b>${esc(c.es)}</b><small>${esc(tipo === 'mon' ? c.set.es : c.es !== c.en ? c.en : '')}${!st.v ? '' : mias.has('1') ? '<span class="sinv"> La tienes, sin indicar versión.</span>' : c.vs && [...mias].some(m => !c.vs.some(v => v.k === m)) ? ' Tienes marcada una versión que ya no figura en el catálogo.' : ''}</small></span>
      <a class="enlace" target="_blank" rel="noopener" href="https://www.cardmarket.com/es/Pokemon/Products/Search?searchString=${encodeURIComponent(c.en)}" aria-label="Buscar ${esc(c.es)} en Cardmarket">Comprar</a>
      ${st.v ? `<span class="vers">${c.vs ? c.vs.map(v => `<label><input type="checkbox" data-v="${esc(v.k)}"${mias.has(v.k) ? ' checked' : ''}>${esc(v.t)}</label>`).join('') : '<small>Versiones sin consultar</small>'}</span>` : `<label class="tic"><input type="checkbox" data-v="1"${una ? ' checked' : ''} aria-label="Tengo ${esc(c.es)} ${esc(c.num)}"></label>`}</li>`;
  };
  const pinta = () => {
    vista.querySelectorAll('[data-f]').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === st.f));
    const l = cartas.filter(c => (st.f === 'todas' || (st.f === 'faltan') === falta(c)) && (!st.q || norm(`${c.es} ${c.en} ${c.num} ${c.set.es}`).includes(st.q)));
    $('#cartas').innerHTML = l.slice(0, st.n).map(fila).join('') || `<li class="nada">${st.q ? 'Ninguna carta coincide.' : st.f === 'faltan' ? 'No te falta ninguna.' : 'Todavía no has marcado ninguna.'}</li>`;
    $('#mas').hidden = l.length <= st.n; resumen();
  };
  const consultar = async () => {
    const e = $('#estado'), sigue = () => vigente() && st.v; e.hidden = false;
    st.fallos = await cargarVersiones(cartas, (a, b) => { if (sigue()) e.textContent = `Consultando versiones: ${a} de ${b}`; }, sigue);
    if (!sigue()) return;
    e.hidden = !st.fallos;
    if (st.fallos) { e.innerHTML = `Sin poder consultar: ${st.fallos}. <button class="btn">Reintentar</button>`; $('button', e).onclick = consultar; }
    pinta();
  };
  const copiarFaltan = async () => {
    const l = cartas.filter(falta).map(c => `${c.es} · ${c.set.es} ${c.num}${st.v && c.vs ? ` · ${c.vs.filter(v => !versiones(c.id).has(v.k)).map(v => v.t).join(' / ')}` : ''}`).join('\n');
    try { await navigator.clipboard.writeText(l); aviso('Lista copiada'); } catch { const t = document.createElement('textarea'); t.value = l; document.body.append(t); t.select(); aviso(document.execCommand('copy') ? 'Lista copiada' : 'No se ha podido copiar'); t.remove(); }
  };
  $('#cartas').onchange = e => {
    const i = e.target, c = cartas.find(x => x.id === i.closest('li').dataset.id), mias = [...versiones(c.id)];
    if (!st.v && !i.checked) {
      const con = mias.filter(v => v !== '1');
      if (con.length && !confirm(`Tienes ${con.length} ${con.length === 1 ? 'versión marcada' : 'versiones marcadas'} de esta carta. ¿Quitarla del todo?`)) return void (i.checked = true);
      mias.forEach(v => marcar(c.id, v, false)); if (porId.has(c.id)) i.checked = true;
    } else {
      if (!marcar(c.id, i.dataset.v, i.checked)) return void (i.checked = !i.checked);
      if (st.v && i.checked && mias.includes('1')) { marcar(c.id, '1', false); i.closest('li').querySelector('.sinv')?.remove(); } // ya sabemos cuál es
    }
    if (!sigo[clave]) { seguir(); navigator.storage?.persist?.(); }
    i.closest('li').classList.toggle('si', !falta(c)); resumen(); recordarCopia();
  };
  $('#filtro').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { st.f = b.dataset.f; st.n = 80; pinta(); } };
  $('#q').oninput = e => { st.q = norm(e.target.value.trim()); st.n = 80; pinta(); }; $('#mas').onclick = () => { st.n += 80; pinta(); };
  $('#ver').onchange = e => { st.v = e.target.checked; const m = leer('iro.versiones', {}); m[clave] = st.v; guardar('iro.versiones', m); $('#estado').hidden = true; pinta(); if (st.v) consultar(); };
  pinta(); if (st.v) consultar();
}

/* ---------- copia de seguridad ---------- */
const recordarCopia = () => { const u = leer('iro.copia', { n: 0 }); if (Object.keys(tengo).length - u.n === 50) aviso('Llevas 50 cartas sin copia de seguridad. Puedes hacerla en «Copia y ajustes».', 7000); };
function pagAjustes() {
  const u = leer('iro.copia', null);
  vista.innerHTML = `<h1>Copia y ajustes</h1><section class="panel"><h2>Copia de seguridad</h2><p>Tu colección se guarda solo en este dispositivo. Si borras los datos del navegador, se pierde.</p><p class="tenue">${u?.f ? `Última copia: ${new Date(u.f).toLocaleDateString('es-ES')}.` : 'Todavía no has hecho ninguna.'}</p>
    <div class="fila"><button class="btn main" id="sacar">Guardar copia</button><label class="btn">Restaurar copia<input type="file" id="meter" accept=".json,application/json"></label></div></section>
    <section class="panel"><h2>Privacidad</h2><p>Sin cuentas, anuncios ni rastreo. Tu colección no sale de este dispositivo. Para mostrar las cartas se consulta TCGdex, que recibe tu dirección IP como cualquier web.</p></section>
    <section class="panel"><h2>Aviso</h2><p>IroDeck es un proyecto de aficionados, gratuito y no oficial. No está hecho, aprobado ni patrocinado por Nintendo, The Pokémon Company, Creatures ni GAME FREAK. Pokémon y los nombres de sus personajes son marcas de sus dueños; aquí solo se usan para identificar las cartas.</p><p>Datos de cartas: <a href="https://tcgdex.dev" target="_blank" rel="noopener">TCGdex</a>, con licencia MIT.</p></section>
    <button class="btn peligro" id="borrar">Borrar toda mi colección</button>`;
  $('#sacar').onclick = () => {
    const a = document.createElement('a'), f = new Date().toISOString(); a.href = URL.createObjectURL(new Blob([JSON.stringify({ tipo: 'irodeck-coleccion', version: 1, fecha: f, tengo, sigo })], { type: 'application/json' }));
    a.download = `irodeck-copia-${f.slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); guardar('iro.copia', { f, n: Object.keys(tengo).length }); pagAjustes();
  };
  $('#meter').onchange = async e => {
    let d; try { d = JSON.parse(await e.target.files[0].text()); } catch { }
    // «deckdex-copia» es el formato de copia anterior
    const m = d?.tipo === 'irodeck-coleccion' ? d.tengo : d?.tipo === 'deckdex-copia' ? d.own : null;
    if (!m || typeof m !== 'object') return aviso('Ese archivo no es una copia de IroDeck');
    const antes = Object.keys(tengo).length, nuevo = { ...tengo }, sig = { ...sigo };
    for (const k of Object.keys(m)) if (m[k] && /^[\w.!?-]{1,40}\|[\w+#. -]{1,80}$/.test(k) && S.has(setDe(k.split('|')[0]))) nuevo[k] = 1;
    for (const [k, x] of Object.entries(d.sigo || {})) if (/^(set|mon):[\w.-]+$/.test(k) && Array.isArray(x?.ids) && x.ids.every(i => typeof i === 'string')) sig[k] ||= { ids: x.ids };
    if (!guardar('iro.tengo', nuevo)) return; tengo = nuevo; indexar(); if (guardar('iro.sigo', sig)) sigo = sig;
    aviso(`Copia restaurada: ${Object.keys(tengo).length - antes} marcas nuevas`);
  };
  $('#borrar').onclick = () => { if (!confirm('¿Borrar todas las cartas marcadas? No se puede deshacer.')) return; tengo = {}; sigo = {}; guardar('iro.tengo', tengo); guardar('iro.sigo', sigo); indexar(); aviso('Colección borrada'); };
}

/* ---------- navegación ---------- */
let turno = 0;
function ruta() {
  const yo = ++turno, vigente = () => yo === turno; let p, a;
  try { [p = '', a] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent); } catch { p = ''; }
  const zona = { buscar: '#/buscar', ajustes: '#/ajustes' }[p] || '#/';
  document.querySelectorAll('nav a').forEach(x => x.getAttribute('href') === zona ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'));
  scrollTo(0, 0);
  if (p === 'buscar') pagBuscar(a); else if (p === 'ajustes') pagAjustes(); else if (p === 'set' || p === 'mon') pagColeccion(p, a, vigente); else pagInicio();
}
addEventListener('hashchange', ruta); ruta();
if (location.protocol !== 'file:') navigator.serviceWorker?.register('sw.js').catch(() => { });
