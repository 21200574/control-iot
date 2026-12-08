// Configuración de Control Sensorial IoT. SIN secretos: el token vive solo en memoria.
export const CONFIG = {
  API_BASE: 'https://iot.leonardoalvarezperez.com',
  WS_BASE: 'wss://iot.leonardoalvarezperez.com',
  VEHICLE_ID: 1,
  HEALTH_PATH: '/',              // GET /          -> API disponible
  DB_HEALTH_PATH: '/salud/bd',   // GET /salud/bd  -> SELECT 1 en RDS (si no existe: «Sin verificar»)
  HEALTH_EVERY_MS: 15000,
  TIMEOUT_MS: 8000,

  SENSORES: {
    maxEdadMs: 500,          // una muestra más vieja que esto se considera atrasada (datos inválidos)
    filtro: 0.25,            // suavizado exponencial de la orientación (0 = nada, 1 = sin filtro)
    muestrasCalibracion: 25, // muestras promediadas para la posición neutral
    maxRuidoCalibracion: 3,  // grados: si el teléfono se mueve más que esto al calibrar, se repite
  },

  // Orientación relativa a la neutral (valores iniciales de la práctica, ajustables en la interfaz).
  ORIENTACION: {
    zonaOrugas: 10,          // grados de beta/gamma para avanzar, retroceder o girar orugas
    zonaCabina: 10,          // grados de alpha para girar la cabina (la práctica sugiere 15; se bajó para que sea más fácil)
    histeresis: 4,           // grados que se restan al umbral para conservar el movimiento activo
    signoBeta: 1,            // 1 = inclinar hacia delante (beta disminuye) es AVANZAR; -1 lo invierte
    signoGamma: 1,           // 1 = inclinar a la derecha (gamma aumenta) es girar a la derecha
    signoAlpha: 1,           // 1 = rotar a la izquierda (alpha aumenta) es cabina a la izquierda
  },

  // Sacudida vertical (eje vertical del mundo).
  SACUDIDA: {
    umbral: 4,               // m/s² de la primera fase (la práctica sugiere 5; más bajo = sacudida más suave)
    umbralFrenado: 2.5,      // m/s² en sentido contrario para confirmar el frenado
    ventanaMinMs: 80,        // el frenado debe llegar entre 80…
    ventanaMaxMs: 400,       // …y 400 ms después del inicio (ventana más amplia que 100–300)
    bloqueoMs: 800,          // después de una sacudida no se reconoce otra
    pulsoMs: 1000,           // pulso: la pala se mueve 1 s y luego DETENER
    filtro: 0.5,             // suavizado de la aceleración vertical
    maxErrorGravedad: 1.5,   // m/s²: validación de la gravedad estimada (si falla, sacudidas desactivadas)
  },

  CONTROL: {
    estableMs: 250,          // un candidato debe mantenerse este tiempo para enviarse
    perdidaMs: 200,          // datos inválidos este tiempo = DETENER
    maxEsperaHttpMs: 6000,
  },

  // Candidato -> clave de acción (ver NOMBRES). Cada clave se resuelve con el catálogo real.
  // Familias: al cambiar de familia se envía DETENER antes (un solo movimiento activo).
  FAMILIA: {
    adelante: 'orugas', atras: 'orugas', izquierda: 'orugas', derecha: 'orugas',
    cabina_izquierda: 'cabina', cabina_derecha: 'cabina',
    pala_subir: 'pala', pala_bajar: 'pala',
    luz: 'accion', silencio: 'accion', demo: 'accion',
  },
  UNA_VEZ: ['luz', 'silencio', 'demo'],
  INICIAL: { luz: true, silencio: false },   // igual que CONTROL: luz encendida, sonido activo

  // Control por voz con IA (servicio auxiliar en EC2, separado de las 21 APIs).
  IA: {
    BASE: 'https://iot.leonardoalvarezperez.com',   // mismo dominio; el proxy envía /voice/* al puerto 8001
    RUTA: '/voice/interpret',
    RUTA_CONFIRMAR: '/voice/confirm',     // «sí» / «no» por voz
    SALUD: '/voice/salud',
    NOMBRE: 'Titán',         // nombre del asistente (como «Alexa»); se puede cambiar en la página
    FIN_ORDEN_MS: 2000,      // tras decir el nombre y la orden, 2 s callado = la orden terminó
    ESPERA_ORDEN_MS: 6000,   // si solo dices el nombre, espera la orden hasta 6 s
    ESPERA_RESPUESTA_MS: 8000, // si se pide confirmación, espera el «sí» / «no» hasta 8 s
    SILENCIO_MS: 900,        // modo audio (sin reconocimiento del navegador): silencio que corta la frase
    TIMEOUT_MS: 25000,
    MAX_MS: 8000,            // duración máxima de la grabación
    VIGENCIA_MS: 20000,      // una propuesta sin confirmar («sí») vence a los 20 s
    DUR_MIN: 500,            // pulso simulado permitido para movimientos
    DUR_MAX: 1000,
    SALUD_CADA_MS: 30000,
    PROVEEDORES: [
      { id: 'gemini', nombre: 'Google Gemini' },
      { id: 'groq', nombre: 'Groq (Whisper + chat)' },
      { id: 'reglas', nombre: 'Prueba sin IA (reglas)' },
    ],
  },
};

// Nombre que se MUESTRA de cada comando (igual que en Control IoT). Los códigos de la BD no cambian:
// el ESP32 y las apps los usan como identificador.
// Joystick 1: Adelante, Retroceder, Girar brazo izquierda/derecha. Joystick 2: Subir/Bajar brazo, Girar izquierda/derecha.
export const ACCION_CODIGO = {
  AVANZAR: 'Adelante', RETROCEDER: 'Retroceder', GIRAR_IZQUIERDA: 'Girar brazo izquierda', GIRAR_DERECHA: 'Girar brazo derecha',
  SUBIR_BRAZO: 'Subir brazo', BAJAR_BRAZO: 'Bajar brazo', CERRAR_PALA: 'Girar izquierda', ABRIR_PALA: 'Girar derecha',
  LUZ_ENCENDER: 'Encender la luz', LUZ_APAGAR: 'Apagar la luz', SILENCIO_ACTIVAR: 'Silenciar', SILENCIO_DESACTIVAR: 'Activar el sonido',
  DETENER: 'Detener',
};

// Clave de acción -> nombres aceptados del catálogo real (sin acentos, minúsculas, «_» = espacio).
// El catálogo no tiene comandos llamados «cabina» ni «pala arriba/abajo». En esta excavadora el firmware
// del ESP32 ejecuta: CERRAR_PALA -> gira la cabina a la izquierda, ABRIR_PALA -> a la derecha,
// SUBIR_BRAZO -> sube (abre) la pala, BAJAR_BRAZO -> baja (cierra) la pala. Cámbialo aquí si tu
// vehículo usa otro mapeo; no se inventan códigos: los id_comando se leen de la API.
export const NOMBRES = {
  adelante: ['avanzar', 'adelante'],
  atras: ['retroceder', 'atras'],
  izquierda: ['girar izquierda', 'giro izquierda', 'izquierda'],
  derecha: ['girar derecha', 'giro derecha', 'derecha'],
  cabina_izquierda: ['cerrar pala'],
  cabina_derecha: ['abrir pala'],
  pala_subir: ['subir brazo'],
  pala_bajar: ['bajar brazo'],
  luz_on: ['luz encender', 'encender luz'],
  luz_off: ['luz apagar', 'apagar luz'],
  silencio_on: ['silencio activar', 'activar silencio'],
  silencio_off: ['silencio desactivar', 'desactivar silencio'],
  detener: ['detener'],
};

export const ETIQUETA = {
  adelante: 'Adelante', atras: 'Retroceder', izquierda: 'Girar brazo izquierda', derecha: 'Girar brazo derecha',
  cabina_izquierda: 'Girar izquierda', cabina_derecha: 'Girar derecha',
  pala_subir: 'Subir brazo', pala_bajar: 'Bajar brazo',
  luz_on: 'LUZ_ENCENDER', luz_off: 'LUZ_APAGAR', silencio_on: 'SILENCIO_ACTIVAR', silencio_off: 'SILENCIO_DESACTIVAR',
  luz: 'LUZ (alternar)', silencio: 'SILENCIO (alternar)', demo: 'DEMO',
  detener: 'DETENER',
};

// Texto del gesto para la interfaz
export const GESTO_TEXTO = {
  adelante: 'Inclinar hacia delante', atras: 'Inclinar hacia atrás',
  izquierda: 'Inclinar a la izquierda', derecha: 'Inclinar a la derecha',
  cabina_izquierda: 'Rotar a la izquierda', cabina_derecha: 'Rotar a la derecha',
  pala_subir: 'Sacudir hacia arriba', pala_bajar: 'Sacudir hacia abajo',
};
