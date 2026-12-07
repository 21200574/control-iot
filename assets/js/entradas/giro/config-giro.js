// Configuración del control por GIROSCOPIO (traída de la práctica 5.2, sin cambios de lógica).
// Claves propias de la 5.2: cabina_* y pala_* (el gemelo las traduce a comandos del catálogo).
export const CONFIG_GIRO = {
  SENSORES: {
    maxEdadMs: 500,          // una muestra más vieja que esto se considera atrasada (datos inválidos)
    filtro: 0.25,            // suavizado exponencial de la orientación (0 = nada, 1 = sin filtro)
    muestrasCalibracion: 25, // muestras promediadas para la posición neutral
    maxRuidoCalibracion: 3,  // grados: si el teléfono se mueve más que esto al calibrar, se repite
  },
  ORIENTACION: {
    zonaOrugas: 10,          // grados de beta/gamma para avanzar, retroceder o girar orugas
    zonaCabina: 10,          // grados de alpha para girar la cabina (la práctica sugiere 15; se bajó para que sea más fácil)
    histeresis: 4,           // grados que se restan al umbral para conservar el movimiento activo
    signoBeta: 1,            // 1 = inclinar hacia delante (beta disminuye) es AVANZAR; -1 lo invierte
    signoGamma: 1,           // 1 = inclinar a la derecha (gamma aumenta) es girar a la derecha
    signoAlpha: 1,           // 1 = rotar a la izquierda (alpha aumenta) es cabina a la izquierda
  },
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
  FAMILIA: {
    adelante: 'orugas', atras: 'orugas', izquierda: 'orugas', derecha: 'orugas',
    cabina_izquierda: 'cabina', cabina_derecha: 'cabina',
    pala_subir: 'pala', pala_bajar: 'pala',
    luz: 'accion', silencio: 'accion', demo: 'accion',
  },
  UNA_VEZ: ['luz', 'silencio', 'demo'],
  INICIAL: { luz: true, silencio: false },   // igual que CONTROL: luz encendida, sonido activo
};
