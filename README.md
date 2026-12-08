# Control IoT — Etapa 1

Frontend modular (HTML5, CSS3, Bootstrap 5, JavaScript ES6+) para controlar el vehículo 1 mediante la API existente en AWS. No incluye backend.

## Interfaz
Pantalla única sin desplazamiento (celular vertical y horizontal, tableta y escritorio). Dos joysticks tipo radar: **Movimiento** (AVANZAR, RETROCEDER, GIRAR_IZQUIERDA, GIRAR_DERECHA) y **Brazo y pala** (SUBIR_BRAZO, BAJAR_BRAZO, CERRAR_PALA a la izquierda, ABRIR_PALA a la derecha). Entre ellos (en horizontal) o debajo (en vertical) están los botones: **Silencio** y **Luz** (interruptores: cada pulsación alterna entre dos comandos distintos, SILENCIO_ACTIVAR / SILENCIO_DESACTIVAR y LUZ_ENCENDER / LUZ_APAGAR, para que el WebSocket distinga cada acción; ver `comandos_luz_silencio.sql`), **un botón por cada DEMO** de la base de datos (un clic la ejecuta; hoy: DEMO 1 con los pasos del joystick de movimiento y DEMO 2 con los del joystick de brazo y pala; ver `limpieza_demos.sql`) y **DETENER** (cancela la DEMO y envía el comando DETENER). Seguimiento de la última acción (solicitado, aceptado por la API, evento WebSocket) y dos indicadores: WebSocket WSS y Servidor AWS. El token se escribe en «Acceso».

El estado de Silencio y Luz lo lleva la pantalla (la base solo guarda el último comando) y se reinicia al recargar. Los comandos se enlazan por nombre con `GET /vehiculos/1/comandos` (ver `NOMBRES` en `assets/js/config.js`). Al soltar un joystick se envía DETENER.

## Monitoreo (práctica 4.2)
La misma aplicación tiene dos vistas, **CONTROL** y **MONITOREO**, con navegación por `#control` / `#monitoreo` (mismo repositorio y mismo GitHub Pages). MONITOREO muestra la tarjeta del **último movimiento** y la tabla de los **10 movimientos individuales más recientes** (# · Movimiento · Fecha · Hora), con los mismos tres indicadores de conectividad.

- **Carga inicial y recuperación (REST):** `GET /vehiculos/1/estado` y `GET /vehiculos/1/historial` (la API ya devuelve los 10 más recientes, del más nuevo al más antiguo). Se repite al abrir MONITOREO y al reconectar el WebSocket.
- **Tiempo real (WSS):** una sola conexión compartida por ambas vistas. `movimiento_manual` actualiza la tarjeta y dispara una consulta del historial confirmado; `demo_movimiento` actualiza solo la tarjeta, porque los pasos de una DEMO no se guardan en el historial. No hay polling del historial.
- **Orden y duplicados:** se ignoran eventos de otro vehículo, repetidos o fuera de orden; una respuesta REST atrasada no sobrescribe un evento más nuevo; la tabla se ordena por `id_historial` y se limita a 10.
- **Fechas:** los eventos WSS traen zona (UTC); las filas de MySQL llegan sin zona y se interpretan como UTC (`DB_FECHAS_EN_UTC` en `assets/js/config.js`). Se muestran en la hora local del dispositivo.
- **Módulos nuevos:** `nav.js` (vistas), `monitor.js` (estado, REST y eventos), `monitor-ui.js` (DOM seguro) y `format.js` (fecha y hora).
- Un evento recibido confirma que el backend lo publicó; no que el vehículo se haya movido.

## Administración (práctica 4.3)

Tercera pestaña (`#administracion`) con **inicio de sesión por correo y contraseña**. La sesión vive solo en memoria (se pide de nuevo al recargar) y cada rol ve únicamente lo suyo; el servidor vuelve a validar cada operación (401/403/404/409/422).

| Rol | Secciones |
|---|---|
| Administrador | Resumen (métricas reales), Unidades, Modelos, Clientes, Asignaciones, Invitados, Demos, Auditoría |
| Usuario | Mis vehículos, Demos (solo las privadas propias), Invitados (sus unidades) |
| Invitado | Mi sesión: cuenta regresiva, comandos permitidos y terminar |

- **Demos:** editor de pasos ordenados (comando, duración, pausa) con validación en cliente y en servidor; de fábrica (admin) y privadas.
- **Invitados:** reserva exclusiva de la unidad por tiempo limitado; al vencer, el servidor detiene la unidad y cierra la sesión.
- CONTROL y MONITOREO se conservan; los tres indicadores (WSS, API, RDS «Sin verificar») siguen arriba.
- **Acceso:** pantalla de inicio con tres botones (Administrador, Cliente, Invitado); si la cuenta no corresponde al botón elegido, se rechaza.
- **Invitado:** solo ve CONTROL (sin Monitoreo ni Administración) y mueve la unidad reservada para su sesión; al iniciar la sesión otra persona, su pantalla se conecta sola y muestra la cuenta regresiva.
- **Nueva unidad:** el formulario usa las columnas de la tabla de vehículos y copia comandos y demos desde una unidad existente (vista previa leída de la base de datos).
- Módulos nuevos: `auth.js`, `admin.js`, `admin-ui.js`, `admin-vistas.js`, `admin-demos.js`, `admin-invitados.js`. Versión de caché: `?v=12`.

## Estructura
`index.html` · `assets/css/styles.css` · `assets/favicon.svg` · `servidor.py` (pruebas locales) · `assets/js/`: `config`, `api` (Fetch), `commands` (único envío de comandos y prioridad de DETENER), `joystick`, `demo`, `websocket`, `health`, `ui`, `app`.

## Ejecución local
`python servidor.py` dentro de esta carpeta y abrir `http://localhost:8080`.

## Integración con la API
- GET sin token: `/vehiculos/1`, `/vehiculos/1/comandos`, `/vehiculos/1/demos`, `/demos/{id}/movimientos`, `GET /` (comprobación de la API).
- POST con encabezado `X-Admin-Token`: `/movimiento`, `/demos/{id}/ejecutar`, `/vehiculos/1/demos/cancelar`. El token solo vive en memoria.
- WebSocket `wss://…/ws/vehiculos/1`: el navegador ofrece el token como subprotocolo `auth.<base64url>`.
- Amazon RDS aparece como «Sin verificar» mientras el backend no exponga un diagnóstico propio (`DB_HEALTH_PATH`).

## Versión de los archivos
Para que el navegador no mezcle archivos viejos con nuevos (caché), el CSS y los módulos JS se cargan con `?v=10`. Al publicar cambios, sustituye ese número en `index.html` y en los `import` de la carpeta `assets/js/` (con buscar y reemplazar en todo el proyecto, por ejemplo `?v=10` por `?v=12`).

## Publicación
GitHub Pages desde la rama `main`, carpeta raíz. Todas las rutas son relativas.

## Alcance
Un evento WebSocket confirma la publicación por el backend, no el movimiento físico. No hay monitoreo, administración ni control del ESP.


## Entrada libre de invitado (v14)
En «Acceso» el botón **Invitado** ya no pide correo ni contraseña: solo «Entrar como invitado». El servidor crea una sesión temporal (10 minutos por defecto) en la excavadora por defecto, la página se conecta al WebSocket y el invitado ve únicamente la pantalla de **Control** (sin Monitoreo ni Administración). Solo una persona a la vez; si la excavadora está ocupada se muestra el aviso. Al cerrar sesión se libera la unidad. Requiere el backend etapa 7 (`POST /invitado/entrar`).

## Gemelo digital (práctica 5.4) — rama `practica-5-4-gemelo-digital`
Pantallita 3D de la excavadora (modelo 970 1:64; 17 × 8 × 4.5 cm) **dentro de la vista Control** (debajo de los controles) y **dentro de Monitoreo**. Control se maneja con los joysticks (las pestañas de entrada simplificadas quedaron ocultas).

- **DEMO** (predeterminado): joysticks, botones, las 4 entradas y las DEMO de la base de datos mueven solo el modelo, sin tráfico físico. **REAL**: confirmación explícita; flujo REST de siempre y el modelo se mueve únicamente con eventos WSS válidos; pérdida de conexión = desarme, parada visual y pose desconocida.
- **Monitoreo**: la pantallita sigue a la unidad por WSS (no envía nada).
- Pantallita: cámara 360°, zoom, sombras, pantalla completa, vistas fijas (Frente, Atrás, Izquierda, Derecha, Arriba, 45°), «Alinear» (reset visual), latencia WSS→render y FPS.
- Detalle completo: `assets/docs/GEMELO.md`. Three.js r160 (MIT) en `assets/vendor/three/`.
- Pruebas: `node --test assets/tests/*.mjs` (115). Versión de caché: `?v=20`.

## Todo en una sola app (v20): Sensorial, Gestos y Voz IA
El menú tiene seis vistas: **Control · Sensorial · Gestos · Voz IA · Monitoreo · Administración**.
Sensorial, Gestos y Voz IA son las pantallas completas de Control Sensorial (prácticas 5.1, 5.2 y 5.3),
en `assets/js/ext/` y `assets/css/ext.css` (estilos solo dentro de `#ext`).

- Usan la sesión, la unidad elegida, el WebSocket, la salud de la API y el gemelo 3D de Control IoT
  (puente en `ext/sensorial-app.js` → `puente`; Control IoT lo llama desde `app.js`). No piden otra sesión ni abren otro WebSocket.
- Solo una fuente de control a la vez: al cambiar de vista se desarma lo de la vista anterior (STOP si había envío real) y la cámara o los sensores se cierran.
- El invitado ve Control, Sensorial, Gestos y Voz IA (no Monitoreo ni Administración).
- Las apps sueltas de Control Gestual y Control Sensorial siguen publicadas igual.
