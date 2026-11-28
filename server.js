// Otaku Gacha — servidor web + API REST. Sin dependencias externas (Node 22.13+).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, hashPassword, checkPassword } = require('./db');

const PORT = process.env.PORT || 3000;
const DEMO = process.env.DEMO !== '0';           // en modo demo el código de verificación se devuelve a la web
const PUBLIC = path.join(__dirname, 'public');
const UPLOADS = path.join(PUBLIC, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

// ---------- Utilidades ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const send = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(data));
};
const now = () => new Date().toISOString();
const plus = ms => new Date(Date.now() + ms).toISOString();
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

function readBody(req, limit = 8e6) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Archivo demasiado grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); } catch { reject(new HttpError(400, 'JSON inválido')); } });
  });
}
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').filter(Boolean).map(c => c.trim().split('=').map(decodeURIComponent)));

function currentUser(req) {
  const token = cookies(req).sid;
  if (!token) return null;
  return db.prepare(`SELECT u.id, u.nombre, u.email, u.genero, u.rol FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
                     WHERE s.token = ? AND s.expira_en > ?`).get(token, now()) || null;
}
function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sesiones (token, usuario_id, expira_en) VALUES (?, ?, ?)').run(token, userId, plus(7 * 864e5));
  return `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 86400}`;
}
const needUser = req => req.user || fail(401, 'Inicia sesión para continuar');
const needAdmin = req => (needUser(req).rol === 'admin' ? req.user : fail(403, 'Solo administradores'));

// REGLA DE NEGOCIO: un producto de una categoría restringida solo puede comprarlo ese género.
const bloqueado = (user, prod) => !!(user && prod.genero_restringido && user.genero !== prod.genero_restringido);

const PROD_SQL = `SELECT p.*, c.slug AS categoria, c.nombre AS categoria_nombre, c.genero_restringido
                  FROM productos p JOIN categorias c ON c.id = p.categoria_id`;
const withFlag = (user, p) => ({ ...p, bloqueado: bloqueado(user, p) });

function cartOf(user) {
  const items = db.prepare(`SELECT ca.cantidad, ca.talla, p.id, p.nombre, p.precio, p.imagen, p.stock, c.genero_restringido
                            FROM carrito ca JOIN productos p ON p.id = ca.producto_id JOIN categorias c ON c.id = p.categoria_id
                            WHERE ca.usuario_id = ?`).all(user.id).map(i => withFlag(user, i));
  const total = items.reduce((a, i) => a + i.precio * i.cantidad, 0);
  return { items, total: Math.round(total * 100) / 100 };
}

// ---------- Pasarela de pago (simulada, modo prueba) ----------
const luhn = n => { let s = 0, alt = false; for (let i = n.length - 1; i >= 0; i--) { let d = +n[i]; if (alt) { d *= 2; if (d > 9) d -= 9; } s += d; alt = !alt; } return s % 10 === 0; };
function procesarPago(metodo, datos, monto) {
  if (metodo === 'tarjeta') {
    const num = String(datos.numero || '').replace(/\D/g, '');
    const [mm, yy] = String(datos.vence || '').split('/').map(Number);
    if (!String(datos.titular || '').trim()) fail(400, 'Ingresa el titular de la tarjeta');
    if (num.length < 13 || num.length > 19 || !luhn(num)) fail(400, 'Número de tarjeta inválido');
    if (!(mm >= 1 && mm <= 12) || new Date(2000 + yy, mm) <= new Date()) fail(400, 'Tarjeta vencida o fecha inválida');
    if (!/^\d{3,4}$/.test(datos.cvv || '')) fail(400, 'CVV inválido');
    const marca = num[0] === '4' ? 'VISA' : num[0] === '5' ? 'MASTERCARD' : num[0] === '3' ? 'AMEX' : 'TARJETA';
    // Tarjeta de prueba que siempre es rechazada por "fondos insuficientes"
    const aprobado = num !== '4000000000000002';
    return { aprobado, detalle: `${marca} ****${num.slice(-4)}`, motivo: aprobado ? null : 'Fondos insuficientes' };
  }
  if (metodo === 'yape') {
    if (!/^9\d{8}$/.test(datos.celular || '')) fail(400, 'Celular de Yape inválido');
    if (!/^\d{6}$/.test(datos.codigo || '')) fail(400, 'El código de aprobación tiene 6 dígitos');
    return { aprobado: datos.codigo !== '000000', detalle: `Yape ***${datos.celular.slice(-3)}`, motivo: 'Código de aprobación incorrecto' };
  }
  fail(400, 'Método de pago no válido');
}

// ---------- Asistente IA (consulta la base de datos) ----------
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function asistente(user, mensaje) {
  const t = norm(mensaje);
  const productos = db.prepare(`${PROD_SQL} WHERE p.activo = 1`).all().map(p => withFlag(user, p));
  const visibles = productos.filter(p => !p.bloqueado);
  const precio = n => `S/ ${n.toFixed(2)}`;
  // Elige el producto con más palabras coincidentes; en empate, uno disponible y de nombre más corto.
  const score = p => norm(p.nombre).split(/\s+/).filter(w => w.length > 3 && t.includes(w)).length;
  const match = productos.map(p => ({ p, s: score(p) })).filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.p.bloqueado - b.p.bloqueado || a.p.nombre.length - b.p.nombre.length)[0]?.p;
  const r = (respuesta, extra = {}) => ({ respuesta, ...extra });

  if (/(agrega|anade|añade|quiero|compra|pon)/.test(t) && match) {
    if (!user) return r('Primero inicia sesión y luego te lo agrego al carrito.', { accion: 'login' });
    if (match.bloqueado) return r(`${match.nombre} no está disponible para tu cuenta.`);
    if (match.stock < 1) return r(`${match.nombre} está agotado por ahora.`);
    db.prepare(`INSERT INTO carrito (usuario_id, producto_id, cantidad) VALUES (?, ?, 1)
                ON CONFLICT(usuario_id, producto_id) DO UPDATE SET cantidad = cantidad + 1`).run(user.id, match.id);
    return r(`Listo, agregué ${match.nombre} (${precio(match.precio)}) a tu carrito.`, { accion: 'carrito' });
  }
  if (/^(hola|buenas|hey)/.test(t)) return r(`¡Hola${user ? ' ' + user.nombre.split(' ')[0] : ''}! Soy Neko-chan. ¿Buscas cosplay, figuras, manga o accesorios?`);
  if (/(envio|delivery|llega|tarda|despacho)/.test(t)) return r('Enviamos a todo el Perú: Lima en 24 a 48 horas y provincias en 3 a 5 días hábiles. El envío es gratis desde S/ 200.');
  if (/(talla|medida)/.test(t)) return r('Los cosplay vienen en S, M, L o XL. Menos de 1.60 m: S. Entre 1.60 y 1.70 m: M. Entre 1.70 y 1.80 m: L. Más de 1.80 m: XL.');
  if (/(pago|pagar|yape|tarjeta)/.test(t)) return r('Aceptamos tarjeta de crédito o débito y Yape, todo por nuestra pasarela segura.');
  if (/(barato|economico|oferta|menos)/.test(t)) {
    const l = [...visibles].sort((a, b) => a.precio - b.precio).slice(0, 3);
    return r('Lo más económico: ' + l.map(p => `${p.nombre} (${precio(p.precio)})`).join(', ') + '.', { productos: l.map(p => p.id) });
  }
  const cats = { cosplay: 'cosplay', figura: 'figuras', manga: 'manga', peluca: 'accesorios', accesorio: 'accesorios', katana: 'accesorios' };
  for (const [k, slug] of Object.entries(cats)) if (t.includes(k) && !match) {
    const l = visibles.filter(p => p.categoria.startsWith(slug)).slice(0, 4);
    if (l.length) return r(`Te recomiendo: ${l.map(p => `${p.nombre} (${precio(p.precio)})`).join(', ')}.`, { productos: l.map(p => p.id) });
  }
  if (match) return r(`${match.nombre}: ${match.descripcion} Cuesta ${precio(match.precio)} y quedan ${match.stock} en stock.${match.bloqueado ? ' No está disponible para tu cuenta.' : ' Dime "agrega" y su nombre para sumarlo al carrito.'}`, { productos: [match.id] });
  if (/(recomienda|sugiere|regalo|que me)/.test(t)) {
    const l = visibles.sort(() => Math.random() - 0.5).slice(0, 3);
    return r('Mis favoritos de hoy: ' + l.map(p => `${p.nombre} (${precio(p.precio)})`).join(', ') + '.', { productos: l.map(p => p.id) });
  }
  return r('Puedo recomendarte productos, decirte tallas, envíos y pagos, o agregar algo a tu carrito. Prueba: "agrega la katana".');
}

// ---------- Rutas ----------
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler });

// Autenticación
route('POST', '/api/auth/registro', async (req) => {
  const b = await readBody(req);
  const nombre = String(b.nombre || '').trim(), email = String(b.email || '').trim().toLowerCase();
  const nac = new Date(b.fecha_nacimiento); const edad = (Date.now() - nac) / 31557600000;
  if (nombre.length < 3) fail(400, 'Ingresa tu nombre completo');
  if (!emailOk(email)) fail(400, 'Correo inválido');
  if (String(b.password || '').length < 8 || !/\d/.test(b.password) || !/[A-Za-z]/.test(b.password)) fail(400, 'La contraseña necesita 8 caracteres con letras y números');
  if (!['mujer', 'hombre'].includes(b.genero)) fail(400, 'Selecciona tu género');
  if (!/^\d{8}$/.test(b.dni || '')) fail(400, 'El DNI debe tener 8 dígitos');
  if (!(edad >= 13 && edad < 110)) fail(400, 'Debes tener al menos 13 años');
  if (!b.acepta) fail(400, 'Debes aceptar la declaración de veracidad');
  if (db.prepare('SELECT 1 FROM usuarios WHERE email = ?').get(email)) fail(409, 'Ese correo ya está registrado');
  if (db.prepare('SELECT 1 FROM usuarios WHERE dni = ?').get(b.dni)) fail(409, 'Ese DNI ya está registrado');
  const { lastInsertRowid: id } = db.prepare(`INSERT INTO usuarios (nombre, email, password, genero, dni, fecha_nacimiento)
    VALUES (?, ?, ?, ?, ?, ?)`).run(nombre, email, hashPassword(b.password), b.genero, b.dni, b.fecha_nacimiento);
  const codigo = String(crypto.randomInt(100000, 1000000));
  db.prepare('INSERT OR REPLACE INTO codigos_verificacion (usuario_id, codigo, expira_en) VALUES (?, ?, ?)').run(id, codigo, plus(15 * 60e3));
  console.log(`[verificación] ${email} -> ${codigo}`);
  return [201, { ok: true, email, ...(DEMO && { codigoDemo: codigo }) }];
});

route('POST', '/api/auth/verificar', async (req, res) => {
  const b = await readBody(req);
  const u = db.prepare('SELECT id, verificado FROM usuarios WHERE email = ?').get(String(b.email || '').toLowerCase()) || fail(404, 'Cuenta no encontrada');
  if (u.verificado) fail(400, 'La cuenta ya está verificada');
  const c = db.prepare('SELECT * FROM codigos_verificacion WHERE usuario_id = ?').get(u.id) || fail(400, 'Solicita un código nuevo');
  if (c.intentos >= 5) fail(429, 'Demasiados intentos, solicita un código nuevo');
  if (c.expira_en < now()) fail(400, 'El código venció, solicita uno nuevo');
  if (c.codigo !== String(b.codigo || '').trim()) {
    db.prepare('UPDATE codigos_verificacion SET intentos = intentos + 1 WHERE usuario_id = ?').run(u.id);
    fail(400, 'Código incorrecto');
  }
  db.prepare('UPDATE usuarios SET verificado = 1 WHERE id = ?').run(u.id);
  db.prepare('DELETE FROM codigos_verificacion WHERE usuario_id = ?').run(u.id);
  return [200, { ok: true }, { 'Set-Cookie': startSession(res, u.id) }];
});

route('POST', '/api/auth/reenviar', async (req) => {
  const b = await readBody(req);
  const u = db.prepare('SELECT id, email FROM usuarios WHERE email = ? AND verificado = 0').get(String(b.email || '').toLowerCase()) || fail(404, 'No hay una cuenta pendiente con ese correo');
  const codigo = String(crypto.randomInt(100000, 1000000));
  db.prepare('INSERT OR REPLACE INTO codigos_verificacion (usuario_id, codigo, expira_en) VALUES (?, ?, ?)').run(u.id, codigo, plus(15 * 60e3));
  console.log(`[verificación] ${u.email} -> ${codigo}`);
  return [200, { ok: true, ...(DEMO && { codigoDemo: codigo }) }];
});

route('POST', '/api/auth/login', async (req, res) => {
  const b = await readBody(req);
  const u = db.prepare('SELECT * FROM usuarios WHERE email = ?').get(String(b.email || '').trim().toLowerCase());
  if (!u || !checkPassword(String(b.password || ''), u.password)) fail(401, 'Correo o contraseña incorrectos');
  if (!u.verificado) return [403, { error: 'Verifica tu cuenta antes de ingresar', pendiente: true, email: u.email }];
  return [200, { ok: true }, { 'Set-Cookie': startSession(res, u.id) }];
});

route('POST', '/api/auth/logout', async (req) => {
  const t = cookies(req).sid; if (t) db.prepare('DELETE FROM sesiones WHERE token = ?').run(t);
  return [200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; Path=/; Max-Age=0' }];
});

route('GET', '/api/auth/yo', async (req) => [200, { usuario: req.user }]);

// Catálogo
route('GET', '/api/categorias', async () => [200, db.prepare('SELECT * FROM categorias ORDER BY id').all()]);
route('GET', '/api/productos', async (req, res, p, url) => {
  const cat = url.searchParams.get('cat'), q = norm(url.searchParams.get('q') || '');
  let list = db.prepare(`${PROD_SQL} WHERE p.activo = 1 ORDER BY p.id`).all();
  if (cat) list = list.filter(x => x.categoria === cat);
  if (q) list = list.filter(x => norm(`${x.nombre} ${x.descripcion} ${x.categoria_nombre}`).includes(q));
  return [200, list.map(x => withFlag(req.user, x))];
});
route('GET', '/api/productos/:id', async (req, res, p) => {
  const x = db.prepare(`${PROD_SQL} WHERE p.id = ? AND p.activo = 1`).get(+p.id) || fail(404, 'Producto no encontrado');
  return [200, withFlag(req.user, x)];
});

// Carrito
route('GET', '/api/carrito', async (req) => [200, cartOf(needUser(req))]);
route('POST', '/api/carrito', async (req) => {
  const user = needUser(req), b = await readBody(req);
  const prod = db.prepare(`${PROD_SQL} WHERE p.id = ? AND p.activo = 1`).get(+b.productoId) || fail(404, 'Producto no encontrado');
  if (bloqueado(user, prod)) fail(403, `Tu cuenta (${user.genero}) no puede comprar productos de ${prod.categoria_nombre}`);
  const cant = Math.max(1, Math.min(10, +b.cantidad || 1));
  const actual = db.prepare('SELECT cantidad FROM carrito WHERE usuario_id = ? AND producto_id = ?').get(user.id, prod.id)?.cantidad || 0;
  if (actual + cant > prod.stock) fail(400, `Solo quedan ${prod.stock} unidades`);
  const talla = prod.tallas && b.talla && prod.tallas.split(',').includes(b.talla) ? b.talla : prod.tallas?.split(',')[0] || null;
  db.prepare(`INSERT INTO carrito (usuario_id, producto_id, cantidad, talla) VALUES (?, ?, ?, ?)
              ON CONFLICT(usuario_id, producto_id) DO UPDATE SET cantidad = cantidad + excluded.cantidad, talla = excluded.talla`).run(user.id, prod.id, cant, talla);
  return [200, cartOf(user)];
});
route('PUT', '/api/carrito/:id', async (req, res, p) => {
  const user = needUser(req), b = await readBody(req), cant = Math.floor(+b.cantidad);
  if (cant <= 0) db.prepare('DELETE FROM carrito WHERE usuario_id = ? AND producto_id = ?').run(user.id, +p.id);
  else {
    const stock = db.prepare('SELECT stock FROM productos WHERE id = ?').get(+p.id)?.stock ?? 0;
    if (cant > stock) fail(400, `Solo quedan ${stock} unidades`);
    db.prepare('UPDATE carrito SET cantidad = ? WHERE usuario_id = ? AND producto_id = ?').run(cant, user.id, +p.id);
  }
  return [200, cartOf(user)];
});
route('DELETE', '/api/carrito/:id', async (req, res, p) => {
  const user = needUser(req);
  db.prepare('DELETE FROM carrito WHERE usuario_id = ? AND producto_id = ?').run(user.id, +p.id);
  return [200, cartOf(user)];
});

// Checkout + pago
route('POST', '/api/checkout', async (req) => {
  const user = needUser(req), b = await readBody(req);
  const { items, total } = cartOf(user);
  if (!items.length) fail(400, 'Tu carrito está vacío');
  if (items.some(i => i.bloqueado)) fail(403, 'Tu carrito tiene productos que tu cuenta no puede comprar');
  for (const i of items) if (i.cantidad > i.stock) fail(400, `Stock insuficiente de ${i.nombre}`);
  const direccion = String(b.direccion || '').trim();
  if (direccion.length < 8) fail(400, 'Ingresa una dirección de envío completa');
  const envio = total >= 200 ? 0 : 15, monto = total + envio;

  const pago = procesarPago(b.metodo, b.datos || {}, monto);
  const ref = 'PAY-' + crypto.randomBytes(5).toString('hex').toUpperCase();
  if (!pago.aprobado) {
    db.prepare('INSERT INTO pagos (usuario_id, metodo, monto, estado, referencia, detalle) VALUES (?, ?, ?, ?, ?, ?)').run(user.id, b.metodo, monto, 'rechazado', ref, pago.detalle);
    fail(402, `Pago rechazado: ${pago.motivo}`);
  }
  const codigo = 'OG-' + Date.now().toString(36).toUpperCase();
  db.exec('BEGIN');
  try {
    const { lastInsertRowid: pid } = db.prepare('INSERT INTO pedidos (codigo, usuario_id, total, direccion) VALUES (?, ?, ?, ?)').run(codigo, user.id, monto, direccion);
    const ins = db.prepare('INSERT INTO pedido_items (pedido_id, producto_id, nombre, precio, cantidad, talla) VALUES (?, ?, ?, ?, ?, ?)');
    const dec = db.prepare('UPDATE productos SET stock = stock - ? WHERE id = ? AND stock >= ?');
    for (const i of items) {
      ins.run(pid, i.id, i.nombre, i.precio, i.cantidad, i.talla);
      if (!dec.run(i.cantidad, i.id, i.cantidad).changes) throw new HttpError(400, `Stock insuficiente de ${i.nombre}`);
    }
    db.prepare('INSERT INTO pagos (pedido_id, usuario_id, metodo, monto, estado, referencia, detalle) VALUES (?, ?, ?, ?, ?, ?, ?)').run(pid, user.id, b.metodo, monto, 'aprobado', ref, pago.detalle);
    db.prepare('DELETE FROM carrito WHERE usuario_id = ?').run(user.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return [201, { ok: true, codigo, total: monto, envio, referencia: ref, detalle: pago.detalle }];
});

route('GET', '/api/pedidos', async (req) => {
  const user = needUser(req);
  const pedidos = db.prepare('SELECT * FROM pedidos WHERE usuario_id = ? ORDER BY id DESC').all(user.id);
  const items = db.prepare('SELECT * FROM pedido_items WHERE pedido_id = ?');
  return [200, pedidos.map(p => ({ ...p, items: items.all(p.id) }))];
});

route('POST', '/api/asistente', async (req) => {
  const b = await readBody(req);
  return [200, asistente(req.user, String(b.mensaje || '').slice(0, 300))];
});

// Administración
route('GET', '/api/admin/resumen', async (req) => {
  needAdmin(req);
  const q = s => db.prepare(s).get();
  return [200, {
    ventas: q("SELECT IFNULL(SUM(total),0) AS v FROM pedidos WHERE estado <> 'cancelado'").v,
    pedidos: q('SELECT COUNT(*) AS n FROM pedidos').n,
    usuarios: q("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'cliente'").n,
    sinStock: q('SELECT COUNT(*) AS n FROM productos WHERE stock = 0 AND activo = 1').n,
  }];
});
route('GET', '/api/admin/productos', async (req) => { needAdmin(req); return [200, db.prepare(`${PROD_SQL} ORDER BY p.id`).all()]; });
function validarProducto(b) {
  const nombre = String(b.nombre || '').trim();
  if (nombre.length < 3) fail(400, 'Nombre muy corto');
  if (!(+b.precio >= 0)) fail(400, 'Precio inválido');
  if (!(Number.isInteger(+b.stock) && +b.stock >= 0)) fail(400, 'Stock inválido');
  if (!db.prepare('SELECT 1 FROM categorias WHERE id = ?').get(+b.categoria_id)) fail(400, 'Categoría inválida');
  return [nombre, String(b.descripcion || ''), +b.precio, +b.stock, +b.categoria_id, String(b.imagen || ''), String(b.tallas || '') || null, b.activo === false ? 0 : 1];
}
route('POST', '/api/admin/productos', async (req) => {
  needAdmin(req); const v = validarProducto(await readBody(req));
  const r = db.prepare('INSERT INTO productos (nombre, descripcion, precio, stock, categoria_id, imagen, tallas, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(...v);
  return [201, { id: Number(r.lastInsertRowid) }];
});
route('PUT', '/api/admin/productos/:id', async (req, res, p) => {
  needAdmin(req); const v = validarProducto(await readBody(req));
  db.prepare('UPDATE productos SET nombre=?, descripcion=?, precio=?, stock=?, categoria_id=?, imagen=?, tallas=?, activo=? WHERE id = ?').run(...v, +p.id);
  return [200, { ok: true }];
});
route('DELETE', '/api/admin/productos/:id', async (req, res, p) => {
  needAdmin(req);
  db.prepare('UPDATE productos SET activo = 0 WHERE id = ?').run(+p.id);   // borrado lógico: los pedidos antiguos lo siguen referenciando
  return [200, { ok: true }];
});
route('POST', '/api/admin/imagen', async (req) => {
  needAdmin(req); const b = await readBody(req);
  const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(b.data || '') || fail(400, 'Sube una imagen PNG, JPG o WEBP');
  const file = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOADS, file), Buffer.from(m[2], 'base64'));
  return [201, { url: `/uploads/${file}` }];
});
route('GET', '/api/admin/pedidos', async (req) => {
  needAdmin(req);
  return [200, db.prepare(`SELECT pe.*, u.nombre AS cliente, u.email, pa.detalle AS pago
    FROM pedidos pe JOIN usuarios u ON u.id = pe.usuario_id LEFT JOIN pagos pa ON pa.pedido_id = pe.id ORDER BY pe.id DESC`).all()];
});
route('PUT', '/api/admin/pedidos/:id', async (req, res, p) => {
  needAdmin(req); const b = await readBody(req);
  if (!['pagado', 'enviado', 'entregado', 'cancelado'].includes(b.estado)) fail(400, 'Estado inválido');
  db.prepare('UPDATE pedidos SET estado = ? WHERE id = ?').run(b.estado, +p.id);
  return [200, { ok: true }];
});
route('GET', '/api/admin/usuarios', async (req) => {
  needAdmin(req);
  return [200, db.prepare('SELECT id, nombre, email, genero, dni, fecha_nacimiento, verificado, rol, creado_en FROM usuarios ORDER BY id DESC').all()];
});

// ---------- Archivos estáticos ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serveStatic(req, res, pathname) {
  const file = path.normalize(path.join(PUBLIC, pathname === '/' ? 'index.html' : pathname));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('No encontrado'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }).end(data);
  });
}

// ---------- Servidor ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, decodeURIComponent(url.pathname));
  try {
    req.user = currentUser(req);
    for (const r of routes) {
      const m = req.method === r.method && r.re.exec(url.pathname);
      if (m) { const [status, data, headers] = await r.handler(req, res, m.groups || {}, url); return send(res, status, data, headers); }
    }
    fail(404, 'Ruta no encontrada');
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Error interno del servidor' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Otaku Gacha listo en http://localhost:${PORT}  (admin: admin@otakugacha.pe / Admin123!)`));
}
module.exports = server;
