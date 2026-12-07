// Configuración del control por GESTOS (traída de la práctica 5.1, sin cambios de lógica).
// Las claves de acción son las mismas de CONTROL (adelante, brazo_arriba, pala_abrir...).
export const CONFIG_GESTOS = {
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
  ESPEJO: true,
  INVERTIR_LATERALIDAD: true,
  GESTOS: {
    factorExtendido: 1.10,  // dedo levantado: punta más lejos de la muñeca que la PIP × este factor
    anguloExtendido: 120,   // y ángulo en la PIP >= este valor (tolerante para cámaras viejas)
    palmaMinima: 0.04,      // palma normalizada mínima (mano demasiado lejos = ambiguo)
    espejo: true,
  },
  CONTROL: {
    estableMs: 250,         // un gesto debe mantenerse este tiempo para confirmarse
    perdidaMs: 200,         // pérdida/ambigüedad de la mano que manda este tiempo = DETENER
    maxEsperaHttpMs: 6000,
  },
  GESTO_A_CLAVE: {
    izquierda: { uno: 'adelante', dos: 'atras', tres: 'izquierda', abierta: 'derecha' },
    derecha: { uno: 'brazo_arriba', dos: 'brazo_abajo', tres: 'pala_cerrar', abierta: 'pala_abrir' },
  },
  COMBOS: {
    'uno+uno': 'luz',            // alterna encender/apagar
    'dos+dos': 'silencio',       // alterna activar/desactivar
    'abierta+abierta': 'demo',   // ejecuta la primera DEMO disponible de la unidad
  },
  UNA_VEZ: ['luz', 'silencio', 'demo'],
  INICIAL: { luz: true, silencio: false },
  FAMILIA: {
    adelante: 'cuerpo', atras: 'cuerpo', izquierda: 'cuerpo', derecha: 'cuerpo',
    brazo_arriba: 'mecanismo', brazo_abajo: 'mecanismo', pala_abrir: 'mecanismo', pala_cerrar: 'mecanismo',
    luz: 'accion', silencio: 'accion', demo: 'accion',
  },
};
