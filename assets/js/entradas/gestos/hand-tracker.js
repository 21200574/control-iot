// Rastreador de manos: envuelve MediaPipe Hand Landmarker (modo VIDEO, 2 manos).
// Solo importa @mediapipe/tasks-vision cuando se pide (carga asíncrona y con manejo de fallos).
export async function crearRastreador(cfg) {
  let modulo;
  try { modulo = await import(cfg.MODULE_URL); }
  catch { throw new Error('No se pudo cargar MediaPipe (¿sin red o bloqueado por el navegador?).'); }
  const { FilesetResolver, HandLandmarker } = modulo;

  let landmarker;
  try {
    const vision = await FilesetResolver.forVisionTasks(cfg.WASM_URL);
    const opciones = delegate => ({
      baseOptions: { modelAssetPath: cfg.MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: cfg.NUM_HANDS,
      minHandDetectionConfidence: cfg.MIN_DETECCION,
      minHandPresenceConfidence: cfg.MIN_PRESENCIA,
      minTrackingConfidence: cfg.MIN_SEGUIMIENTO,
    });
    try { landmarker = await HandLandmarker.createFromOptions(vision, opciones('GPU')); }
    catch { landmarker = await HandLandmarker.createFromOptions(vision, opciones('CPU')); }
  } catch (e) {
    throw new Error(`No se pudo inicializar el modelo de manos: ${e?.message ?? e}`);
  }

  let ultimoTiempoVideo = -1, ultimaMarca = 0;

  return {
    // Devuelve null si el fotograma NO es nuevo (evita inferencias duplicadas).
    detectar(video, ahora = performance.now()) {
      if (video.readyState < 2 || video.currentTime === ultimoTiempoVideo) return null;
      ultimoTiempoVideo = video.currentTime;
      const marca = Math.max(ahora, ultimaMarca + 1);   // monotónica estricta
      ultimaMarca = marca;
      const r = landmarker.detectForVideo(video, marca);
      return (r.landmarks ?? []).map((landmarks, i) => {
        const cat = r.handedness?.[i]?.[0] ?? r.handednesses?.[i]?.[0] ?? {};
        return { landmarks, etiqueta: cat.categoryName ?? '', score: cat.score ?? 0 };
      });
    },
    cerrar() { try { landmarker.close(); } catch { /* ya cerrado */ } },
  };
}

// Conexiones de la mano (referencia oficial de MediaPipe, 21 puntos).
export const CONEXIONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
