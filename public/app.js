// Otaku Gacha — lógica del cliente (consume la API REST del servidor)
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => 'S/ ' + Number(n).toFixed(2);
const FALLBACK = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 125'%3E%3Crect width='100' height='125' fill='%23ffd400'/%3E%3Ctext x='50' y='68' font-size='14' text-anchor='middle' font-family='sans-serif'%3ESin foto%3C/text%3E%3C/svg%3E";
window.imgFail = el => { el.onerror = null; el.src = FALLBACK; };
const img = (src, alt) => `<img src="${esc(src || FALLBACK)}" alt="${esc(alt)}" loading="lazy" onerror="imgFail(this)">`;

async function api(url, opts = {}) {
  const res = await fetch(url, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Error de conexión'); e.status = res.status; e.data = data; throw e; }
  return data;
}
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2800); };
const formData = f => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
const openModal = id => $(id).classList.add('on');
const closeModals = () => document.querySelectorAll('.modal').forEach(m => m.classList.remove('on'));

let user = null, cats = [], products = [], filter = '', cart = { items: [], total: 0 };

/* ---------- Sesión ---------- */
async function loadUser() {
  user = (await api('/api/auth/yo')).usuario;
  $('#accBtn').textContent = user ? 'Salir' : 'Ingresar';
  $('#who').textContent = user ? `Hola, ${user.nombre.split(' ')[0]} · cuenta ${user.genero} verificada` : '';
  $('#adminLink').hidden = user?.rol !== 'admin';
  $('#ordersBtn').hidden = !user;
  await Promise.all([loadProducts(), loadCart()]);
}
function authTab(m) {
  ['fLogin', 'fReg', 'fVer'].forEach(id => $('#' + id).hidden = id !== m);
  $('#tLogin').classList.toggle('yel', m === 'fLogin'); $('#tReg').classList.toggle('yel', m === 'fReg');
  document.querySelectorAll('#mAuth .err').forEach(e => e.textContent = '');
  openModal('#mAuth');
}
let pendingEmail = '';
function showVerify(email, code) {
  pendingEmail = email; authTab('fVer'); $('#vMail').textContent = email;
  $('#vDemo').hidden = !code; $('#vCode').textContent = code || '';
}
$('#tLogin').onclick = () => authTab('fLogin'); $('#tReg').onclick = () => authTab('fReg'); $('#heroReg').onclick = () => authTab('fReg');
$('#accBtn').onclick = async e => { e.preventDefault(); if (user) { await api('/api/auth/logout', { method: 'POST' }); toast('Sesión cerrada'); loadUser(); } else authTab('fLogin'); };

$('#fLogin').onsubmit = async e => {
  e.preventDefault(); const err = e.target.querySelector('.err');
  try { await api('/api/auth/login', { method: 'POST', body: formData(e.target) }); closeModals(); e.target.reset(); await loadUser(); toast(`¡Bienvenido/a, ${user.nombre.split(' ')[0]}!`); }
  catch (x) {
    if (x.data?.pendiente) { const r = await api('/api/auth/reenviar', { method: 'POST', body: { email: x.data.email } }); showVerify(x.data.email, r.codigoDemo); }
    else err.textContent = x.message;
  }
};
$('#fReg').onsubmit = async e => {
  e.preventDefault(); const d = formData(e.target); d.acepta = e.target.acepta.checked;
  try { const r = await api('/api/auth/registro', { method: 'POST', body: d }); e.target.reset(); showVerify(r.email, r.codigoDemo); }
  catch (x) { e.target.querySelector('.err').textContent = x.message; }
};
$('#fVer').onsubmit = async e => {
  e.preventDefault();
  try { await api('/api/auth/verificar', { method: 'POST', body: { email: pendingEmail, codigo: e.target.codigo.value } }); closeModals(); e.target.reset(); await loadUser(); toast(`Cuenta verificada como ${user.genero}`); }
  catch (x) { e.target.querySelector('.err').textContent = x.message; }
};
$('#resend').onclick = async () => { try { const r = await api('/api/auth/reenviar', { method: 'POST', body: { email: pendingEmail } }); showVerify(pendingEmail, r.codigoDemo); toast('Código reenviado'); } catch (x) { $('#fVer .err').textContent = x.message; } };

/* ---------- Catálogo ---------- */
async function loadCats() {
  cats = await api('/api/categorias');
  $('#filters').innerHTML = [{ slug: '', nombre: 'Todo' }, ...cats].map(c => `<button class="chip" data-f="${esc(c.slug)}" aria-pressed="${filter === c.slug}">${esc(c.nombre)}</button>`).join('');
}
async function loadProducts() {
  const q = $('#q').value.trim();
  products = await api(`/api/productos?cat=${encodeURIComponent(filter)}&q=${encodeURIComponent(q)}`);
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c.dataset.f === filter));
  $('#grid').innerHTML = products.length ? products.map(p => `
    <article class="card">
      <a href="#" class="pic ${p.bloqueado ? 'lock' : ''}" data-view="${p.id}" aria-label="Ver ${esc(p.nombre)}">${img(p.imagen, p.nombre)}<span class="tag">${esc(p.categoria_nombre)}</span>${p.stock < 5 ? `<span class="stock">${p.stock ? 'Quedan ' + p.stock : 'Agotado'}</span>` : ''}</a>
      <div class="body">
        <h3>${esc(p.nombre)}</h3>
        ${p.bloqueado ? '<p class="lockmsg">No disponible para tu cuenta</p>' : ''}
        <div class="row"><span class="price">${money(p.precio)}</span><button class="btn sm ${p.bloqueado ? '' : 'red'}" data-add="${p.id}" ${p.bloqueado || !p.stock ? 'disabled' : ''}>Agregar</button></div>
      </div>
    </article>`).join('') : '<div class="empty">No encontramos productos. Prueba otra búsqueda.</div>';
}
function viewProduct(id) {
  const p = products.find(x => x.id === id); if (!p) return;
  const tallas = p.tallas ? p.tallas.split(',') : [];
  $('#prodBody').innerHTML = `<div class="detail">${img(p.imagen, p.nombre)}<div style="display:grid;gap:12px;align-content:start">
    <span class="tag" style="position:static;justify-self:start">${esc(p.categoria_nombre)}</span>
    <h2>${esc(p.nombre)}</h2><p>${esc(p.descripcion)}</p><span class="price">${money(p.precio)}</span>
    <p class="note">${p.stock ? `${p.stock} en stock` : 'Agotado'}</p>
    ${tallas.length ? `<label>Talla<select id="talla">${tallas.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>` : ''}
    ${p.bloqueado ? '<p class="lockmsg">Tu cuenta no puede comprar esta categoría.</p>' : ''}
    <button class="btn red" data-add="${p.id}" ${p.bloqueado || !p.stock ? 'disabled' : ''}>Agregar al carrito</button></div></div>`;
  openModal('#mProd');
}
let qTimer; $('#q').oninput = () => { clearTimeout(qTimer); qTimer = setTimeout(loadProducts, 250); };

/* ---------- Carrito ---------- */
function renderCart() {
  const envio = cart.total >= 200 || !cart.items.length ? 0 : 15;
  $('#count').textContent = cart.items.reduce((a, i) => a + i.cantidad, 0);
  $('#subtotal').textContent = money(cart.total); $('#envio').textContent = envio ? money(envio) : 'Gratis';
  $('#total').textContent = money(cart.total + envio); $('#payTotal').textContent = money(cart.total + envio);
  $('#items').innerHTML = cart.items.length ? cart.items.map(i => `<div class="it">${img(i.imagen, i.nombre)}
    <div><b>${esc(i.nombre)}</b>${i.talla ? `<div class="note">Talla ${esc(i.talla)}</div>` : ''}${i.bloqueado ? '<p class="lockmsg">Bloqueado para tu cuenta</p>' : ''}
    <div class="qty"><button data-q="${i.id}" data-n="${i.cantidad - 1}" aria-label="Quitar uno">−</button><span>${i.cantidad}</span><button data-q="${i.id}" data-n="${i.cantidad + 1}" aria-label="Agregar uno">+</button></div></div>
    <span class="price" style="font-size:16px">${money(i.precio * i.cantidad)}</span></div>`).join('') : `<div class="empty">${user ? 'Tu carrito está vacío' : 'Inicia sesión para ver tu carrito'}</div>`;
}
async function loadCart() { cart = user ? await api('/api/carrito') : { items: [], total: 0 }; renderCart(); }
async function addToCart(id) {
  if (!user) { authTab('fLogin'); toast('Inicia sesión para comprar'); return; }
  try { cart = await api('/api/carrito', { method: 'POST', body: { productoId: id, talla: $('#talla')?.value } }); renderCart(); toast('Agregado al carrito'); }
  catch (x) { toast(x.message); }
}
const openCart = o => { $('#drawer').classList.toggle('open', o); $('#shade').classList.toggle('on', o); $('#cartErr').textContent = ''; };
$('#cartBtn').onclick = e => { e.preventDefault(); openCart(true); };

/* ---------- Pago ---------- */
let payMethod = 'tarjeta';
function payMode(m) { payMethod = m; $('#fCard').hidden = m !== 'tarjeta'; $('#fYape').hidden = m !== 'yape'; $('#pCard').classList.toggle('yel', m === 'tarjeta'); $('#pYape').classList.toggle('yel', m === 'yape'); }
$('#pCard').onclick = () => payMode('tarjeta'); $('#pYape').onclick = () => payMode('yape');
$('#fCard').numero.oninput = e => e.target.value = e.target.value.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim();
$('#toPay').onclick = () => {
  if (!user) { openCart(false); authTab('fLogin'); return; }
  if (!cart.items.length) return $('#cartErr').textContent = 'Agrega productos primero';
  if (cart.items.some(i => i.bloqueado)) return $('#cartErr').textContent = 'Quita los productos bloqueados para tu cuenta';
  openCart(false); $('#payForm').hidden = false; $('#payOk').hidden = true; payMode('tarjeta'); openModal('#mPay');
};
async function pay(e) {
  e.preventDefault(); const f = e.target, err = f.querySelector('.err'), btn = f.querySelector('button');
  btn.disabled = true; const label = btn.textContent; btn.textContent = 'Procesando...'; err.textContent = '';
  try {
    const r = await api('/api/checkout', { method: 'POST', body: { metodo: payMethod, direccion: $('#dir').value, datos: formData(f) } });
    f.reset(); $('#payForm').hidden = true; $('#payOk').hidden = false;
    $('#okTxt').textContent = `Pedido ${r.codigo} por ${money(r.total)} pagado con ${r.detalle}. Referencia ${r.referencia}.`;
    await Promise.all([loadCart(), loadProducts()]);
  } catch (x) { err.textContent = x.message; }
  finally { btn.disabled = false; btn.textContent = label; }
}
$('#fCard').onsubmit = pay; $('#fYape').onsubmit = pay;

/* ---------- Mis pedidos ---------- */
$('#ordersBtn').onclick = async e => {
  e.preventDefault(); const list = await api('/api/pedidos');
  $('#ordersBody').innerHTML = list.length ? `<div class="scroll"><table><thead><tr><th>Pedido</th><th>Fecha</th><th>Productos</th><th>Estado</th><th class="num">Total</th></tr></thead><tbody>${list.map(p => `<tr><td>${esc(p.codigo)}</td><td>${esc(p.creado_en.slice(0, 10))}</td><td>${p.items.map(i => `${esc(i.nombre)} ×${i.cantidad}`).join('<br>')}</td><td>${esc(p.estado)}</td><td class="num">${money(p.total)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Aún no tienes pedidos</div>';
  openModal('#mOrders');
};

/* ---------- Cápsula 3D ---------- */
const rots = ['', 'rotateY(90deg)', 'rotateY(180deg)', 'rotateY(-90deg)', 'rotateX(90deg)', 'rotateX(-90deg)'];
function buildCube() {
  const h = $('#cube').offsetWidth / 2, faces = cats.map(c => ({ slug: c.slug, nombre: c.nombre, img: products.find(p => p.categoria === c.slug)?.imagen }));
  faces.push({ slug: '', nombre: 'Todo el catálogo', img: products[13]?.imagen });
  $('#cube').innerHTML = faces.slice(0, 6).map((f, i) => `<div class="face" data-face="${esc(f.slug)}" style="background-image:url('${esc(f.img || '')}');transform:${rots[i]} translateZ(${h}px)"><span>${esc(f.nombre)}</span></div>`).join('');
}
let rx = -16, ry = 28, drag = null; const auto = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const setRot = () => $('#cube').style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
(function spin() { if (auto && !drag) { ry += .3; setRot(); } requestAnimationFrame(spin); })();
const st = $('#stage');
st.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, m: 0 }; st.setPointerCapture(e.pointerId); });
st.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.m += Math.abs(dx) + Math.abs(dy); ry += dx * .6; rx -= dy * .6; drag.x = e.clientX; drag.y = e.clientY; setRot(); });
st.addEventListener('pointerup', e => {
  const moved = drag && drag.m > 6; drag = null; if (moved) return;
  const f = document.elementFromPoint(e.clientX, e.clientY)?.closest('.face');
  if (f) { filter = f.dataset.face; loadProducts(); $('#catalogo').scrollIntoView({ behavior: 'smooth' }); }
});

/* ---------- Asistente IA + voz ---------- */
function say(t, who = 'bot') {
  const m = document.createElement('div'); m.className = 'msg ' + who; m.textContent = t; $('#log').append(m); $('#log').scrollTop = 1e6;
  if (who === 'bot' && $('#speak').checked && 'speechSynthesis' in window) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'es-PE'; speechSynthesis.speak(u); } catch {} }
}
$('#chatForm').onsubmit = async e => {
  e.preventDefault(); const t = $('#chatIn').value.trim(); if (!t) return;
  say(t, 'me'); $('#chatIn').value = '';
  try {
    const r = await api('/api/asistente', { method: 'POST', body: { mensaje: t } }); say(r.respuesta);
    if (r.accion === 'login') authTab('fLogin');
    if (r.accion === 'carrito') loadCart();
  } catch { say('Ups, no pude conectarme con la tienda. Intenta de nuevo.'); }
};
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function listen(btn, done) {
  if (!SR) { toast('Tu navegador no soporta voz. Usa Chrome o Edge.'); return; }
  try {
    const r = new SR(); r.lang = 'es-PE';
    r.onresult = e => done(e.results[0][0].transcript);
    r.onerror = e => toast(e.error === 'not-allowed' ? 'Permite el uso del micrófono' : 'No te escuché, intenta otra vez');
    r.onend = () => btn.classList.remove('mic', 'on'); btn.classList.add('mic', 'on'); r.start();
  } catch { toast('No se pudo activar el micrófono'); }
}
$('#micSearch').onclick = e => listen(e.currentTarget, t => { $('#q').value = t; loadProducts(); });
$('#micChat').onclick = e => listen(e.currentTarget, t => { $('#chatIn').value = t; $('#chatForm').requestSubmit(); });

/* ---------- Eventos globales ---------- */
document.addEventListener('click', async e => {
  const t = e.target;
  const chip = t.closest('.chip'); if (chip) { filter = chip.dataset.f; loadProducts(); }
  const add = t.closest('[data-add]'); if (add) addToCart(+add.dataset.add);
  const view = t.closest('[data-view]'); if (view) { e.preventDefault(); viewProduct(+view.dataset.view); }
  const q = t.closest('[data-q]');
  if (q) { try { cart = await api('/api/carrito/' + q.dataset.q, { method: 'PUT', body: { cantidad: +q.dataset.n } }); renderCart(); } catch (x) { toast(x.message); } }
  if (t.closest('[data-close]')) t.closest('.modal').classList.remove('on');
  if (t.closest('[data-close-cart]') || t === $('#shade')) openCart(false);
  if (t.classList.contains('modal')) t.classList.remove('on');
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { openCart(false); closeModals(); } });

(async () => {
  try { await loadCats(); await loadUser(); buildCube(); setRot(); new ResizeObserver(buildCube).observe($('#cube')); }
  catch { $('#grid').innerHTML = '<div class="empty">No se pudo conectar con el servidor. ¿Ejecutaste <b>npm start</b>?</div>'; }
  say('¡Hola! Soy Neko-chan, tu asistente otaku. Pregúntame por productos, tallas o envíos.');
})();
}
