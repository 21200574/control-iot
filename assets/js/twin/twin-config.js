// Configuración del gemelo digital (práctica 5.4). SIN secretos.
//
// Unidad: METROS. Ejes de Three.js: Y hacia arriba; el frente de la excavadora mira hacia +X.
// Todas las medidas salen de la tabla de assets/docs/MEDIDAS.md. Las marcadas «estimada» se
// tomaron de las fotos del modelo comercial y se deben reemplazar por las medidas de la unidad real.

export const MEDIDAS = {
  // Medidas GLOBALES del fabricante (ficha «Tamaño del producto»): 17 cm de largo total con el brazo
  // en reposo, 8 cm de alto y 4.5 cm de ancho. Las medidas de cada pieza se obtuvieron por
  // proporción sobre esa ficha y las fotos del modelo; ver assets/docs/MEDIDAS.md.
  totalLargo: 0.170, totalAlto: 0.080, totalAncho: 0.045,
  // Chasis inferior y orugas
  largoOruga: 0.085,        // largo total de cada oruga
  altoOruga: 0.018,         // alto de la oruga
  anchoOruga: 0.0105,       // ancho de cada oruga
  separacionOrugas: 0.033,  // centro a centro (se usa en la cinemática diferencial)
  ruedasPorOruga: 5,
  // Plataforma giratoria (cabina + motor + contrapeso)
  largoPlataforma: 0.085,
  anchoPlataforma: 0.044,
  altoPlataforma: 0.022,
  alturaPlataforma: 0.020,  // del suelo a la base de la plataforma
  cabina: { largo: 0.021, ancho: 0.019, alto: 0.027 },
  // Brazo: distancias entre pasadores
  pluma: 0.083,             // brazo principal (pasador plataforma → pasador del brazo secundario)
  brazo: 0.047,             // brazo secundario (pasador → pasador del cucharón)
  cucharon: { ancho: 0.019, largo: 0.024, alto: 0.018 },
  pasadorPluma: { x: 0.028, y: 0.008, z: 0.007 },   // pasador de la pluma respecto a la base de la plataforma (+Z = derecha)
};

// Pose inicial y límites angulares (grados). Positivo = antihorario visto desde arriba (izquierda)
// para la torreta; positivo = hacia arriba para la pluma.
export const LIMITES = {
  torreta: { min: -155, max: 155, inicial: 0 },     // 310° de giro total (dato del fabricante)
  pluma: { min: 28, max: 62, inicial: 33 },        // min: el cucharón toca el suelo; max: estimado (calibrar con la Prueba F)
  // Al subir/bajar el brazo se mueven el brazo secundario y el cucharón (acoplados a la pluma).
  acoplePluma: { brazo: -0.5, cucharon: -0.8 },     // grados de cada pieza por grado de pluma
  brazoInicial: -92,                               // relativo a la pluma
  cucharonInicial: -45,                             // relativo al brazo
};

// Velocidades ESTIMADAS (se calibran con mediciones reales, Prueba F).
export const VELOCIDADES = {
  oruga: 0.04,          // m/s de cada oruga al avanzar
  giroOruga: 0.02,      // m/s de cada oruga (en sentidos opuestos) al girar todo el vehículo
  torreta: 40,          // °/s
  pluma: 18,            // °/s
};

// Comando real del catálogo (nombre en la base de datos) → qué hace en el modelo.
// Mapeo confirmado por el dueño de la unidad:
//   joystick 1 ▲▼  AVANZAR / RETROCEDER     → las dos orugas juntas
//   joystick 1 ◀▶  GIRAR_IZQUIERDA/DERECHA  → gira la cabina con el brazo (torreta)
//   joystick 2 ◀▶  CERRAR_PALA / ABRIR_PALA → todo el vehículo gira en su lugar
//   joystick 2 ▲▼  SUBIR_BRAZO / BAJAR_BRAZO → brazo y cucharón
// canal: el ESP32 tiene dos salidas independientes (joystick 1 y joystick 2); un comando nuevo
// reemplaza al anterior del MISMO canal. DETENER para ambos.
export const MOVIMIENTOS = {
  AVANZAR: { canal: 'a', tipo: 'traslacion', signo: 1 },
  RETROCEDER: { canal: 'a', tipo: 'traslacion', signo: -1 },
  GIRAR_IZQUIERDA: { canal: 'a', tipo: 'torreta', signo: 1 },
  GIRAR_DERECHA: { canal: 'a', tipo: 'torreta', signo: -1 },
  CERRAR_PALA: { canal: 'b', tipo: 'giroVehiculo', signo: 1 },
  ABRIR_PALA: { canal: 'b', tipo: 'giroVehiculo', signo: -1 },
  SUBIR_BRAZO: { canal: 'b', tipo: 'pluma', signo: 1 },
  BAJAR_BRAZO: { canal: 'b', tipo: 'pluma', signo: -1 },
  DETENER: { tipo: 'detener' },
};

export const SYNC = {
  // El firmware detiene cada salida a los 60 s si no llega DETENER (MAX_CUERPO_MS y DURACION_GARRA).
  // El gemelo nunca anima más que eso: no prolonga movimientos por falta de STOP.
  maxSinStopMs: 60000,
  maxDeltaS: 0.1,            // tras una pausa, el paso de tiempo se limita (evita saltos)
  recordarEventos: 200,      // huellas recientes para descartar duplicados
};

// Clave de la app CONTROL (joystick, gestos, giroscopio, voz) → nombre del catálogo.
export const CLAVE_A_NOMBRE = {
  adelante: 'AVANZAR', atras: 'RETROCEDER', izquierda: 'GIRAR_IZQUIERDA', derecha: 'GIRAR_DERECHA',
  brazo_arriba: 'SUBIR_BRAZO', brazo_abajo: 'BAJAR_BRAZO', pala_abrir: 'ABRIR_PALA', pala_cerrar: 'CERRAR_PALA',
  detener: 'DETENER',
};
