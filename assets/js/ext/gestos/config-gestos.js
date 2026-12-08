// Configuración de Control Gestual IoT. SIN secretos: el token vive solo en memoria (nunca aquí).
export const CONFIG = {
  API_BASE: 'https://iot.leonardoalvarezperez.com',
  WS_BASE: 'wss://iot.leonardoalvarezperez.com',
  VEHICLE_ID: 1,
  HEALTH_PATH: '/',              // GET /  -> API disponible
  DB_HEALTH_PATH: '/salud/bd',   // GET /salud/bd -> SELECT 1 en RDS (si no existe: «Sin verificar»)
  HEALTH_EVERY_MS: 15000,
  TIMEOUT_MS: 8000,

  // MediaPipe Tasks Vision: versión FIJA del paquete y del WASM (deben coincidir).
  MEDIAPIPE: {
    VERSION: '0.10.14',
    MODULE_URL: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
    WASM_URL: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
    MODEL_URL: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    NUM_HANDS: 2,
    MIN_DETECCION: 0.5,
    MIN_PRESENCIA: 0.4,     // algo más tolerante para cámaras de baja calidad
    MIN_SEGUIMIENTO: 0.4,
  },

  // Vista tipo selfie: el video se muestra en espejo.
  ESPEJO: true,
  // MediaPipe supone una imagen ya espejada; con el fotograma original de la cámara la etiqueta
  // sale invertida. Con true: etiqueta «Left» = tu mano DERECHA. Se puede invertir en la interfaz.
  INVERTIR_LATERALIDAD: true,

  // Umbrales de gestos (ajustables en la interfaz). Ver docs/GESTOS.md.
  GESTOS: {
    factorExtendido: 1.10,  // dedo levantado: punta más lejos de la muñeca que la PIP × este factor
    anguloExtendido: 120,   // y ángulo en la PIP >= este valor (tolerante para cámaras viejas)
    palmaMinima: 0.04,      // palma normalizada mínima (mano demasiado lejos = ambiguo)
    espejo: true,
  },

  // Seguridad y filtros temporales (valores iniciales ajustables).
  CONTROL: {
    estableMs: 250,         // un gesto debe mantenerse este tiempo para confirmarse
    perdidaMs: 200,         // pérdida/ambigüedad de la mano que manda este tiempo = DETENER
    maxEsperaHttpMs: 6000,
  },

  // Gesto -> clave de acción (catálogo real). Se cuentan los dedos levantados de cada mano; el puño es reposo.
  // Izquierda = joystick de MOVIMIENTO · Derecha = joystick de BRAZO Y PALA (igual que la app CONTROL).
  GESTO_A_CLAVE: {
    izquierda: { uno: 'adelante', dos: 'atras', tres: 'izquierda', abierta: 'derecha' },
    derecha: { uno: 'brazo_arriba', dos: 'brazo_abajo', tres: 'pala_cerrar', abierta: 'pala_abrir' },
  },

  // Gestos con LAS DOS MANOS a la vez (mismo gesto en ambas). Cualquier otra combinación de dos
  // manos con comando es un conflicto y se responde con DETENER.
  COMBOS: {
    'uno+uno': 'luz',            // alterna encender/apagar
    'dos+dos': 'silencio',       // alterna activar/desactivar
    'abierta+abierta': 'demo',   // ejecuta la primera DEMO disponible de la unidad
  },
  // Acciones de una sola vez: se envían al confirmarse y no se repiten hasta cambiar de gesto.
  UNA_VEZ: ['luz', 'silencio', 'demo'],
  // Estado con el que arranca la excavadora (igual que en CONTROL): luz encendida, sonido activo.
  INICIAL: { luz: true, silencio: false },

  // Familia del comando: al cambiar de familia se envía DETENER antes (el ESP32 mueve cuerpo y
  // mecanismos por separado, y solo uno debe estar activo).
  FAMILIA: {
    adelante: 'cuerpo', atras: 'cuerpo', izquierda: 'cuerpo', derecha: 'cuerpo',
    brazo_arriba: 'mecanismo', brazo_abajo: 'mecanismo', pala_abrir: 'mecanismo', pala_cerrar: 'mecanismo',
    luz: 'accion', silencio: 'accion', demo: 'accion',
  },
};

// Nombres del catálogo aceptados para cada acción (sin acentos, minúsculas, «_» = espacio).
export const NOMBRES = {
  adelante: ['avanzar', 'adelante'],
  atras: ['retroceder', 'atras'],
  izquierda: ['girar izquierda', 'giro izquierda', 'izquierda'],
  derecha: ['girar derecha', 'giro derecha', 'derecha'],
  brazo_arriba: ['subir brazo'],
  brazo_abajo: ['bajar brazo'],
  pala_abrir: ['abrir pala'],
  pala_cerrar: ['cerrar pala'],
  luz_on: ['luz encender', 'encender luz'],
  luz_off: ['luz apagar', 'apagar luz'],
  silencio_on: ['silencio activar', 'activar silencio'],
  silencio_off: ['silencio desactivar', 'desactivar silencio'],
  detener: ['detener'],
};

export const ETIQUETA = {
  adelante: 'AVANZAR', atras: 'RETROCEDER', izquierda: 'GIRAR_IZQUIERDA', derecha: 'GIRAR_DERECHA',
  brazo_arriba: 'SUBIR_BRAZO', brazo_abajo: 'BAJAR_BRAZO', pala_abrir: 'ABRIR_PALA', pala_cerrar: 'CERRAR_PALA',
  luz_on: 'LUZ_ENCENDER', luz_off: 'LUZ_APAGAR', silencio_on: 'SILENCIO_ACTIVAR', silencio_off: 'SILENCIO_DESACTIVAR',
  luz: 'LUZ (alternar)', silencio: 'SILENCIO (alternar)', demo: 'DEMO',
  detener: 'DETENER',
};
