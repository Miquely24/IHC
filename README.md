# Otaku Gacha · Tienda web otaku

Aplicación web completa: frontend, API REST en Node.js y base de datos SQLite.

## Funcionalidades

| Requisito | Cómo está resuelto |
|---|---|
| Login y registro de usuario | Contraseñas cifradas con scrypt + sal, sesión con cookie HttpOnly (7 días) |
| Verificación de cuenta | Código de 6 dígitos que vence en 15 min, máximo 5 intentos; DNI y correo únicos; edad mínima 13 años |
| Verificación de género | El género se registra y verifica con la cuenta. **El servidor** bloquea que una cuenta de hombre agregue o pague productos de "Cosplay mujer" (no solo se oculta en la web) |
| Pasarela de pago | Tarjeta (validación Luhn, vencimiento, CVV) y Yape. Se guarda solo la marca y los últimos 4 dígitos. Descuenta stock en una transacción |
| Agente IA | "Neko-chan" consulta la base de datos: recomienda, busca, informa stock, tallas y envíos, y agrega productos al carrito |
| Interfaz por voz | Búsqueda y chat por micrófono (Web Speech API) y respuestas leídas en voz alta |
| Interactividad 3D | Cápsula 3D con fotos de cada categoría; se arrastra para girar y al tocar una cara filtra el catálogo |
| Versión mobile | Diseño responsive (catálogo a 2 columnas, carrito a pantalla completa) |
| Panel admin | Resumen de ventas, CRUD de productos, **subida de fotos**, cambio de estado de pedidos, lista de usuarios |

## Requisitos

- **Node.js 22.13 o superior** (usa el SQLite que ya viene en Node; no hay que instalar paquetes ni MySQL).
  Comprueba tu versión con `node -v`. Descarga: https://nodejs.org

## Cómo ejecutar

```bash
cd otaku-gacha
npm start
```

Abre **http://localhost:3000**. La primera vez se crea `data/tienda.db` con 19 productos de ejemplo.

Para reiniciar la base de datos: `npm run reset-db` y luego `npm start`.

## Cuentas y datos de prueba

| Qué | Valor |
|---|---|
| Administrador | `admin@otakugacha.pe` / `Admin123!` → enlace **Admin** en la barra |
| Tarjeta aprobada | `4242 4242 4242 4242`, fecha futura (ej. `12/29`), CVV `123` |
| Tarjeta rechazada | `4000 0000 0000 0002` (fondos insuficientes) |
| Yape | Celular `9XXXXXXXX`, cualquier código de 6 dígitos menos `000000` |

**Código de verificación:** en modo demo aparece en la pantalla y en la consola del servidor.
Para producción, ejecuta con `DEMO=0 npm start` y conecta un servicio de correo (por ejemplo Nodemailer) en la ruta `/api/auth/registro` de `server.js`.

## Estructura

```
otaku-gacha/
├── server.js        API REST + servidor de archivos
├── db.js            Conexión SQLite, cifrado de contraseñas y datos iniciales
├── schema.sql       Tablas de la base de datos
├── package.json
├── data/            tienda.db (se crea sola)
└── public/
    ├── index.html   Tienda
    ├── app.js       Lógica de la tienda
    ├── admin.html   Panel de administración
    ├── admin.js
    ├── styles.css
    └── uploads/     Fotos subidas desde el panel admin
```

## Base de datos

```
usuarios ─┬─< sesiones
          ├─< codigos_verificacion
          ├─< carrito >── productos >── categorias (genero_restringido)
          ├─< pedidos ─< pedido_items >── productos
          └─< pagos >── pedidos
```

La regla de género vive en `categorias.genero_restringido`: "Cosplay mujer" tiene el valor `mujer`, así que solo
las cuentas con `genero = 'mujer'` pueden comprarla. Puedes aplicar la misma regla a otra categoría desde la base de datos.

## API

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/registro` | Crear cuenta (envía código) |
| POST | `/api/auth/verificar` | Verificar código e iniciar sesión |
| POST | `/api/auth/reenviar` | Nuevo código |
| POST | `/api/auth/login` · `/api/auth/logout` | Sesión |
| GET | `/api/auth/yo` | Usuario actual |
| GET | `/api/categorias` · `/api/productos?cat=&q=` · `/api/productos/:id` | Catálogo (marca `bloqueado` según el usuario) |
| GET/POST | `/api/carrito` | Ver / agregar |
| PUT/DELETE | `/api/carrito/:id` | Cambiar cantidad / quitar |
| POST | `/api/checkout` | Pagar y crear pedido |
| GET | `/api/pedidos` | Mis pedidos |
| POST | `/api/asistente` | Agente IA |
| GET | `/api/admin/resumen` · `/api/admin/pedidos` · `/api/admin/usuarios` | Admin |
| GET/POST/PUT/DELETE | `/api/admin/productos[/:id]` | CRUD productos |
| POST | `/api/admin/imagen` | Subir foto (PNG, JPG, WEBP hasta 5 MB) |
| PUT | `/api/admin/pedidos/:id` | Cambiar estado del pedido |

## Fotos de productos

Las fotos iniciales son fotografías reales de [Pexels](https://www.pexels.com) (licencia libre, uso comercial permitido)
y se cargan desde internet. Para usar tus propias fotos: Panel admin → Editar → **Subir foto del producto**;
se guardan en `public/uploads/`. Si una foto no carga, se muestra un recuadro "Sin foto".

## Notas

- La voz necesita Chrome o Edge, y el micrófono funciona en `localhost` o con HTTPS.
- El pago es un **simulador**. Para cobrar de verdad se integra una pasarela como Culqi, Niubiz o Mercado Pago en `procesarPago()` de `server.js`.
