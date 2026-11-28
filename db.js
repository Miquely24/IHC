// Base de datos SQLite (módulo nativo de Node 22: node:sqlite)
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'tienda.db'));

db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

// ---------- Contraseñas (scrypt + sal) ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// ---------- Datos iniciales ----------
const px = id => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=640`;

function seed() {
  const hay = db.prepare('SELECT COUNT(*) AS n FROM categorias').get().n;
  if (hay) return;

  const cats = [
    ['cosplay-mujer', 'Cosplay mujer', 'mujer'],
    ['cosplay-hombre', 'Cosplay hombre', null],
    ['figuras', 'Figuras', null],
    ['manga', 'Manga', null],
    ['accesorios', 'Accesorios', null],
  ];
  const insCat = db.prepare('INSERT INTO categorias (slug, nombre, genero_restringido) VALUES (?, ?, ?)');
  for (const c of cats) insCat.run(...c);
  const catId = slug => db.prepare('SELECT id FROM categorias WHERE slug = ?').get(slug).id;

  // [nombre, descripción, precio, stock, categoría, foto pexels, tallas]
  const productos = [
    ['Cosplay maid anime', 'Vestido maid con delantal y encaje, tela satinada.', 219, 12, 'cosplay-mujer', 13201354, 'S,M,L'],
    ['Cosplay neko urbano', 'Conjunto con orejas de gato, falda y medias.', 189, 15, 'cosplay-mujer', 17825319, 'S,M,L'],
    ['Kimono guerrera con katana', 'Kimono floral con obi y katana de utilería.', 289, 8, 'cosplay-mujer', 7778825, 'S,M,L'],
    ['Cosplay pirata anime', 'Chaleco, falda y accesorios de pirata.', 239, 10, 'cosplay-mujer', 29901253, 'S,M,L'],
    ['Cosplay hechicera morada', 'Vestido de fantasía con capa y detalles dorados.', 259, 6, 'cosplay-mujer', 34601316, 'S,M,L'],
    ['Traje samurái con sombrero', 'Hakama, haori y sombrero de paja.', 249, 10, 'cosplay-hombre', 38480951, 'M,L,XL'],
    ['Samurái de la sombra', 'Traje oscuro con máscara y sash rojo.', 229, 9, 'cosplay-hombre', 40989175, 'M,L,XL'],
    ['Ronin tradicional', 'Kimono de viaje con sombrero y espada de espuma.', 269, 7, 'cosplay-hombre', 29145660, 'M,L,XL'],
    ['Armadura samurái réplica', 'Armadura decorativa con casco, para exhibición o cosplay.', 899, 2, 'cosplay-hombre', 38919504, 'Única'],
    ['Figura de acción anime 25 cm', 'PVC pintado a mano, pose dinámica.', 159, 20, 'figuras', 34956928, null],
    ['Figura alas rosadas', 'Figura con alas grandes y espada, base incluida.', 189, 11, 'figuras', 38293336, null],
    ['Figura con motocicleta', 'Diorama de personaje con moto negra.', 219, 5, 'figuras', 38293334, null],
    ['Set de figuras coleccionables', 'Pack de figuras variadas para vitrina.', 129, 14, 'figuras', 16075337, null],
    ['Pack manga shōnen 5 tomos', 'Cinco tomos en español, edición estándar.', 165, 25, 'manga', 18848524, null],
    ['Colección de cómics y manga', 'Caja sorpresa con 8 tomos variados.', 199, 10, 'manga', 6214570, null],
    ['Katana decorativa', 'Katana de exhibición con funda, no afilada.', 149, 9, 'accesorios', 40509481, null],
    ['Peluca rosa rizada', 'Fibra resistente al calor, 45 cm.', 79, 30, 'accesorios', 4724468, null],
    ['Peluca rosa ondulada', 'Ondas largas, 60 cm, con gorro de malla.', 89, 18, 'accesorios', 6923197, null],
    ['Set de pelucas de colores', 'Tres pelucas cortas: azul, morada y verde.', 139, 12, 'accesorios', 4718638, null],
  ];
  const insProd = db.prepare(`INSERT INTO productos (nombre, descripcion, precio, stock, categoria_id, imagen, tallas)
                              VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (const [n, d, p, s, c, foto, t] of productos) insProd.run(n, d, p, s, catId(c), px(foto), t);

  db.prepare(`INSERT INTO usuarios (nombre, email, password, genero, dni, fecha_nacimiento, verificado, rol)
              VALUES (?, ?, ?, ?, ?, ?, 1, 'admin')`)
    .run('Administrador', 'admin@otakugacha.pe', hashPassword('Admin123!'), 'hombre', '00000000', '1990-01-01');
  console.log('Base de datos creada con datos de ejemplo.');
}
seed();

module.exports = { db, hashPassword, checkPassword };
