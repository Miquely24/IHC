-- Esquema de la base de datos de Otaku Gacha (SQLite)

CREATE TABLE IF NOT EXISTS usuarios (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre           TEXT    NOT NULL,
  email            TEXT    NOT NULL UNIQUE,
  password         TEXT    NOT NULL,                 -- sal:hash (scrypt)
  genero           TEXT    NOT NULL CHECK (genero IN ('mujer','hombre')),
  dni              TEXT    NOT NULL UNIQUE,
  fecha_nacimiento TEXT    NOT NULL,
  verificado       INTEGER NOT NULL DEFAULT 0,
  rol              TEXT    NOT NULL DEFAULT 'cliente' CHECK (rol IN ('cliente','admin')),
  creado_en        TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS codigos_verificacion (
  usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  codigo     TEXT    NOT NULL,
  expira_en  TEXT    NOT NULL,
  intentos   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sesiones (
  token      TEXT    PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_en  TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS categorias (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  slug               TEXT NOT NULL UNIQUE,
  nombre             TEXT NOT NULL,
  genero_restringido TEXT CHECK (genero_restringido IN ('mujer','hombre'))  -- solo ese género puede comprar
);

CREATE TABLE IF NOT EXISTS productos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre       TEXT    NOT NULL,
  descripcion  TEXT    NOT NULL DEFAULT '',
  precio       REAL    NOT NULL CHECK (precio >= 0),
  stock        INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  imagen       TEXT,
  tallas       TEXT,
  activo       INTEGER NOT NULL DEFAULT 1,
  creado_en    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS carrito (
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  producto_id INTEGER NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
  cantidad    INTEGER NOT NULL CHECK (cantidad > 0),
  talla       TEXT,
  PRIMARY KEY (usuario_id, producto_id)
);

CREATE TABLE IF NOT EXISTS pedidos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo     TEXT    NOT NULL UNIQUE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  total      REAL    NOT NULL,
  estado     TEXT    NOT NULL DEFAULT 'pagado' CHECK (estado IN ('pagado','enviado','entregado','cancelado')),
  direccion  TEXT    NOT NULL,
  creado_en  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pedido_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  pedido_id   INTEGER NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
  producto_id INTEGER NOT NULL REFERENCES productos(id),
  nombre      TEXT    NOT NULL,
  precio      REAL    NOT NULL,
  cantidad    INTEGER NOT NULL,
  talla       TEXT
);

CREATE TABLE IF NOT EXISTS pagos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  pedido_id  INTEGER REFERENCES pedidos(id),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  metodo     TEXT    NOT NULL CHECK (metodo IN ('tarjeta','yape')),
  monto      REAL    NOT NULL,
  estado     TEXT    NOT NULL CHECK (estado IN ('aprobado','rechazado')),
  referencia TEXT    NOT NULL,
  detalle    TEXT,                                   -- p. ej. "VISA ****4242" (nunca la tarjeta completa)
  creado_en  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_productos_categoria ON productos(categoria_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_usuario ON pedidos(usuario_id);
