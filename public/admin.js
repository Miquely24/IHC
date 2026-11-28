// Panel de administración: CRUD de productos, subida de fotos, pedidos y usuarios
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => 'S/ ' + Number(n).toFixed(2);
async function api(url, opts = {}) {
  const res = await fetch(url, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Error'); e.status = res.status; throw e; }
  return data;
}
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2500); };

let prods = [], cats = [], editing = null;

async function loadAll() {
  const [r, p, o, u] = await Promise.all([api('/api/admin/resumen'), api('/api/admin/productos'), api('/api/admin/pedidos'), api('/api/admin/usuarios')]);
  prods = p;
  $('#kpis').innerHTML = [['Ventas', money(r.ventas)], ['Pedidos', r.pedidos], ['Clientes', r.usuarios], ['Sin stock', r.sinStock]].map(([k, v]) => `<div class="kpi">${k}<b>${esc(v)}</b></div>`).join('');
  $('#tProd').innerHTML = p.map(x => `<tr><td><img class="thumb" src="${esc(x.imagen)}" alt=""></td><td>${esc(x.nombre)}</td><td>${esc(x.categoria_nombre)}</td><td class="num">${money(x.precio)}</td><td class="num">${x.stock}</td><td>${x.activo ? 'Visible' : 'Oculto'}</td><td><button class="btn sm" data-edit="${x.id}">Editar</button> ${x.activo ? `<button class="btn sm" data-del="${x.id}">Ocultar</button>` : ''}</td></tr>`).join('');
  $('#tPed').innerHTML = o.length ? o.map(x => `<tr><td>${esc(x.codigo)}</td><td>${esc(x.cliente)}<div class="note">${esc(x.email)}</div></td><td>${esc(x.creado_en.slice(0, 16))}</td><td>${esc(x.pago || '')}</td><td class="num">${money(x.total)}</td><td><select data-estado="${x.id}" aria-label="Estado">${['pagado', 'enviado', 'entregado', 'cancelado'].map(s => `<option ${s === x.estado ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('') : '<tr><td colspan="6">Aún no hay pedidos</td></tr>';
  $('#tUsr').innerHTML = u.map(x => `<tr><td>${esc(x.nombre)}</td><td>${esc(x.email)}</td><td>${esc(x.genero)}</td><td>${esc(x.dni)}</td><td>${x.verificado ? 'Sí' : 'Pendiente'}</td><td>${esc(x.rol)}</td></tr>`).join('');
}

function openEdit(p) {
  editing = p?.id || null; const f = $('#fProd'); f.reset(); f.querySelector('.err').textContent = '';
  $('#editTitle').textContent = p ? 'Editar producto' : 'Nuevo producto';
  if (p) { for (const k of ['nombre', 'descripcion', 'precio', 'stock', 'categoria_id', 'tallas', 'imagen']) f[k].value = p[k] ?? ''; f.activo.checked = !!p.activo; }
  $('#prev').src = p?.imagen || ''; $('#mEdit').classList.add('on');
}
$('#newProd').onclick = () => openEdit(null);
$('#imgUrl').oninput = e => $('#prev').src = e.target.value;
$('#file').onchange = e => {
  const file = e.target.files[0]; if (!file) return;
  if (file.size > 5e6) return toast('La imagen debe pesar menos de 5 MB');
  const rd = new FileReader();
  rd.onload = async () => {
    try { const r = await api('/api/admin/imagen', { method: 'POST', body: { data: rd.result } }); $('#imgUrl').value = r.url; $('#prev').src = r.url; toast('Foto subida'); }
    catch (x) { toast(x.message); }
  };
  rd.readAsDataURL(file);
};
$('#fProd').onsubmit = async e => {
  e.preventDefault(); const f = e.target;
  const body = { nombre: f.nombre.value, descripcion: f.descripcion.value, precio: f.precio.value, stock: f.stock.value, categoria_id: f.categoria_id.value, tallas: f.tallas.value, imagen: f.imagen.value, activo: f.activo.checked };
  try { await api(editing ? `/api/admin/productos/${editing}` : '/api/admin/productos', { method: editing ? 'PUT' : 'POST', body }); $('#mEdit').classList.remove('on'); toast('Producto guardado'); loadAll(); }
  catch (x) { f.querySelector('.err').textContent = x.message; }
};

document.addEventListener('click', async e => {
  const ed = e.target.closest('[data-edit]'); if (ed) openEdit(prods.find(p => p.id === +ed.dataset.edit));
  const del = e.target.closest('[data-del]'); if (del) { await api(`/api/admin/productos/${del.dataset.del}`, { method: 'DELETE' }); toast('Producto ocultado'); loadAll(); }
  if (e.target.closest('[data-close]')) $('#mEdit').classList.remove('on');
});
document.addEventListener('change', async e => {
  const s = e.target.closest('[data-estado]');
  if (s) { await api(`/api/admin/pedidos/${s.dataset.estado}`, { method: 'PUT', body: { estado: s.value } }); toast('Estado actualizado'); loadAll(); }
});

(async () => {
  const me = (await api('/api/auth/yo')).usuario;
  if (me?.rol !== 'admin') { $('#denied').hidden = false; return; }
  cats = await api('/api/categorias');
  $('#selCat').innerHTML = cats.map(c => `<option value="${c.id}">${esc(c.nombre)}${c.genero_restringido ? ' (solo ' + esc(c.genero_restringido) + ')' : ''}</option>`).join('');
  $('#panel').hidden = false; loadAll();
})();
}
