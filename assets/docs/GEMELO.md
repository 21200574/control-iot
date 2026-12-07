# Práctica 5.4 — Gemelo digital de la excavadora IoT

Pantallita 3D **dentro de la vista CONTROL** (debajo de los controles, con la barra «Entrada»: Joystick · Gestos · Giroscopio · Voz IA y el selector DEMO/REAL) y **dentro de MONITOREO** (sigue a la unidad por WSS). Administración no la muestra. No es una aplicación aparte: reutiliza la sesión, el catálogo real (`GET /vehiculos/{id}/comandos`), el cliente REST (`commands.js` / `api.js`), el **único** WebSocket de CONTROL y los indicadores API / WSS / RDS. No se modificaron las 21 APIs, el esquema de RDS ni el firmware.

## 1. Arquitectura y archivos

```
assets/js/twin/
  twin-config.js     Medidas (m), límites, velocidades, mapeo comando → movimiento, parámetros de sincronización
  twin-motion.js     Cinemática PURA (sin Three.js): integra por delta, plazos, límites, orugas diferenciales
  twin-sync.js       DEMO/REAL, filtro de eventos WSS (vehículo, tipo, duplicados, obsoletos), desarme, latencia
  twin-model.js      Modelo 3D con grupos de Three.js, materiales PBR, pivotes en pasadores, pistones entre anclajes
  twin-view.js       Escena, cámara, luces, sombras, suelo, OrbitControls, bucle rAF con delta acotado, vistas fijas
  mini-gemelo.js     Pantallita reutilizable (también la usan Control Gestual y Control Sensorial)
  twin-app.js        Vista Control: árbitro de las 4 entradas, DETENER, DEMO/REAL, DEMO de la BD en el simulador; Monitoreo en modo ESPEJO
  fuentes/           Adaptadores de las 4 entradas (misma interfaz: activar, desactivar, detener, fallar, cambioModo)
    fuente-gestos.js · fuente-giro.js · fuente-voz.js   (el joystick es el de siempre de la vista Control)
assets/js/entradas/  Módulos traídos sin cambios de lógica de las prácticas 5.1 (gestos), 5.2 (giroscopio) y 5.3 (voz)
assets/vendor/three/ three.module.min.js y OrbitControls.js (r160, licencia MIT), servidos desde el propio Pages
assets/tests/        twin.test.mjs + pruebas traídas de 5.1/5.2/5.3 (node --test)
```

Principios: cada módulo tiene una responsabilidad (carga del modelo, cinemática, sincronización, UI, transporte). El visor recibe `THREE` y `OrbitControls` por inyección; la cinemática y la sincronización no conocen Three.js ni el DOM, por eso se prueban con datos sintéticos. Agregar una entrada nueva = agregar un adaptador en `fuentes/` sin tocar los demás (abierto/cerrado).

Three.js se carga con import dinámico + `importmap` después de pintar la página; una sola escena WebGL se mueve entre Control y Monitoreo.

## 2. Contratos reales usados (sin cambios)

| Uso | Contrato |
|---|---|
| Catálogo | `GET /vehiculos/{id}/comandos` → `{id_comando, codigo, nombre, activo}`; el gemelo enlaza **por nombre** |
| Enviar comando (REAL) | `POST /movimiento` `{id_vehiculo, id_comando}` con `Authorization: Bearer` |
| Evento de comando | WSS `{tipo:"movimiento_manual", id_vehiculo, id_comando, estado, fecha_hora}` |
| Paso de DEMO | WSS `{tipo:"demo_movimiento", id_vehiculo, id_comando, comando, duracion_ms, orden, fecha_hora}` |
| Voz con IA | `POST /voice/interpret` (servicio auxiliar en EC2, práctica 5.3) |

Significado de cada señal: **HTTP 200** = la API aceptó y registró la orden. **Evento WSS** = el backend la publicó (ejecución *reportada*, la misma que recibe el ESP32). **No hay telemetría**: ninguna señal confirma la posición física; por eso en REAL la pose se etiqueta **«ESTIMADA (sin sensores)»**.

## 3. Movimientos (mapeo confirmado por el dueño de la unidad)

| Comando real | Entrada | Movimiento del modelo | Canal |
|---|---|---|---|
| `AVANZAR` / `RETROCEDER` | joystick 1 ▲▼ | las dos orugas juntas (traslación) | a |
| `GIRAR_IZQUIERDA` / `GIRAR_DERECHA` | joystick 1 ◀▶ | gira la cabina con el brazo (torreta, tope ±155° = 310°) | a |
| `CERRAR_PALA` / `ABRIR_PALA` | joystick 2 ◀▶ | gira todo el vehículo en su lugar (orugas en sentidos opuestos) | b |
| `SUBIR_BRAZO` / `BAJAR_BRAZO` | joystick 2 ▲▼ | pluma + brazo + cucharón (acoplados) | b |
| `DETENER` | botón, Esc, soltar joystick, «alto» | detiene los dos canales | — |

Orugas (cinemática diferencial): `v = (vD + vI)/2`, `ω = (vD − vI)/separación` con separación = 3.3 cm.
Cada movimiento se **integra cada fotograma** con el tiempo real; se detiene con DETENER, al vencer su plazo (duración del paso de DEMO o, en manual, 60 s = el mismo tope del firmware) o al llegar al límite. No hay animaciones fijas por evento ni movimientos prolongados por falta de STOP.

## 4. Jerarquía cinemática y pivotes

```
excavadora (raíz: x, z, rumbo)
└ chassis
  ├ track_left · track_right            (banda con textura que se desplaza; rodillos y ruedas giran por distancia)
  └ turret_pivot (eje Y, sobre la corona)
    ├ platform → cab, engine, counterweight, beacon (baliza: se enciende con LUZ)
    ├ boom_cylinder_l/r, stick_cylinder, bucket_cylinder (pistones: camisa + vástago entre anclajes)
    └ boom_pivot (eje Z, en el pasador) → boom → stick_pivot → stick → bucket_pivot → bucket
```

| Unión | Eje | Pose inicial | Mín | Máx | Velocidad (estimada) |
|---|---|---|---|---|---|
| Torreta | Y (vertical) | 0° | −155° | +155° | 40 °/s |
| Pluma | Z (transversal) | 33° | 28° (cucharón en el suelo) | 62° | 18 °/s |
| Brazo | acoplado | −92° rel. | — | — | −0.5 °/° de pluma |
| Cucharón | acoplado | −45° rel. | — | — | −0.8 °/° de pluma |
| Orugas | — | — | — | — | 4 cm/s avance · 2 cm/s por oruga al girar |

Las velocidades y los topes de la pluma son **estimados** y se ajustan con la Prueba F.

## 5. Prueba A — medidas reales vs. modelo

Medidas globales del fabricante («Tamaño del producto» del modelo 970 1:64, idéntico a la unidad). El modelo se midió con `Box3` en la pose inicial.

| Medida | Real | Modelo | Error |
|---|---|---|---|
| Largo total | 17.0 cm | 16.9 cm | −0.6 % |
| Alto total | 8.0 cm | 8.1 cm | +1.3 % |
| Ancho total | 4.5 cm | 4.6 cm | +2.2 % |
| Largo de oruga | — (por proporción) | 8.5 cm | sin medir |

Las medidas de cada pieza (oruga, cabina, pluma, brazo, cucharón) se obtuvieron por proporción sobre la ficha y las fotos; para la entrega se reemplazan por mediciones con regla de la unidad propia. Detalles reproducidos: cabina blanca con vidrios oscuros y rejilla, número «970», letrero «TRUCK» rojo en la pluma, cofre gris con rejillas inclinadas y bloque del motor, contrapeso con franja gris, orugas con tacos, 5 rodillos, rueda guía y catarina, cucharón gris con 5 dientes, pistones negros con vástago cromado y baliza naranja.

Vistas para comparar con las fotos: menú **Vista…** de la pantallita (Frente, Atrás, Izquierda, Derecha, Arriba, 45°). El cucharón está montado como retroexcavadora (boca hacia la máquina), igual que la unidad.

## 6. DEMO y REAL

- **DEMO (predeterminado):** las 4 entradas, los botones y las DEMO de la base de datos mueven solo el modelo (las DEMO se leen con `GET /demos/{id}/movimientos` y se reproducen en el simulador); **no hay peticiones de movimiento**.
- **MONITOREO (ESPEJO):** la pantallita no envía nada; sigue los eventos WSS de la unidad (pose estimada).
- **REAL:** exige confirmación explícita, sesión, API disponible, WSS en línea y DETENER en el catálogo; muestra la unidad. Las entradas envían por REST y el modelo **solo** se mueve con el evento WSS válido del vehículo seleccionado. Se muestran *Solicitado → Aceptado (HTTP) → Reportado (WSS)* y la latencia recepción→render.
- **Pérdida de WSS o API en REAL:** parada visual inmediata, **desarme** y pose **DESCONOCIDA**; se intenta DETENER por REST y, si no se confirma, se avisa. Al reconectar **no se reproduce nada**; hay que rearmar y alinear la pose («Alinear pose» = reset **visual**, no mueve la excavadora).
- **Árbitro:** una sola entrada activa; cambiar de entrada o de modo envía DETENER. La voz conserva la **confirmación** («¿Avanzar? Di sí o no»); gestos y giroscopio conservan estabilidad, pérdida = DETENER y rearme manual.

## 7. Seguridad

HTTPS/WSS (Pages + dominio con certificado); sin contenido mixto (Three.js va dentro del repositorio). El token vive solo en memoria. No hay claves de IA, AWS ni RDS en el código: la clave de Gemini está únicamente en el `.env` del EC2. La duración de los movimientos está acotada y los códigos se validan contra el catálogo real. **Antes de una prueba REAL:** autorización docente, zona despejada, parada local a la mano y verificar el watchdog de 60 s del ESP32.

## 8. Pruebas

`node --test assets/tests/*.mjs` → 115 pruebas (21 del gemelo: avance, retroceso, giro diferencial, topes de torreta y pluma, acople, DETENER, plazo de 60 s, reemplazo por canal, DEMO/REAL, eventos de otro vehículo, tipo ajeno, id desconocido, duplicado, obsoleto, desconexión sin replay, latencia; más las de gestos, giroscopio y voz).

| Prueba | Cómo |
|---|---|
| B (DEMO) | Joystick en cada dirección: cada unión, topes y orugas; DETENER. Sin tráfico de red de movimiento. |
| C (WSS sin hardware) | REAL con el ESP32 apagado; Postman o extensión WSS en `wss://…/ws/vehiculos/1` ve cada comando y DETENER. |
| D (fallas) | Cortar red / WSS: desarme y pose desconocida; eventos duplicados y atrasados ignorados; cambiar entrada = DETENER. |
| E (REAL supervisado) | Movimientos breves con autorización docente y parada local; comparar modelo y unidad. |
| F (calibración) | Medir distancia recorrida en 2 s de AVANZAR y ángulo de 2 s de cada giro; ajustar `VELOCIDADES` y repetir. |

Rendimiento: el GLB no se usa (grupos de Three.js); la librería pesa 0.7 MB y el modelo se genera en el navegador. Objetivo ≥ 30 FPS en escritorio y móvil (se muestra en la pantalla).

## 9. Pantallitas en las otras apps

- **Control Gestual (5.1):** panel «Gemelo digital 3D» bajo los controles de la cámara. Modo local = simula cada gesto; envío habilitado = sigue los eventos WSS.
- **Control Sensorial (5.2) y Voz · IA (5.3):** panel «Gemelo digital 3D» compartido por las dos páginas (`assets/js/gemelo.js`). Simulación = repite cada orden; envío real = sigue los eventos WSS.
