// Captura de audio: getUserMedia + MediaRecorder. Sin DOM: entrega niveles para dibujar la onda.
// Máximo 8 s; al terminar o cancelar se liberan las pistas del micrófono.
const TIPOS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/aac'];

export function mimeCompatible() {
  if (typeof MediaRecorder === 'undefined') return '';
  return TIPOS.find(t => MediaRecorder.isTypeSupported?.(t)) ?? '';
}

export function disponibilidadAudio() {
  if (!window.isSecureContext) return 'El micrófono exige HTTPS (o localhost).';
  if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador no permite usar el micrófono.';
  if (typeof MediaRecorder === 'undefined') return 'Este navegador no tiene MediaRecorder.';
  if (!mimeCompatible()) return 'Este navegador no graba en un formato compatible.';
  return '';
}

export function crearGrabadora({ maxMs = 8000, onNivel = () => {}, onAutoFin = () => {} } = {}) {
  let stream = null, rec = null, ctx = null, analizador = null, raf = 0, timer = 0;
  let chunks = [], inicio = 0, mime = '', picoRms = 0, resolver = null;

  function liberar() {
    cancelAnimationFrame(raf); clearTimeout(timer);
    stream?.getTracks().forEach(t => t.stop());
    ctx?.close().catch(() => {});
    stream = null; ctx = null; analizador = null; rec = null;
  }

  function medir() {
    if (!analizador) return;
    const datos = new Uint8Array(analizador.fftSize);
    analizador.getByteTimeDomainData(datos);
    let suma = 0;
    for (const v of datos) { const x = (v - 128) / 128; suma += x * x; }
    const rms = Math.sqrt(suma / datos.length);
    picoRms = Math.max(picoRms, rms);
    onNivel(datos, rms, performance.now() - inicio);
    raf = requestAnimationFrame(medir);
  }

  async function iniciar() {
    if (rec) throw new Error('Ya se está grabando.');
    mime = mimeCompatible();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    } catch (e) {
      throw new Error(e.name === 'NotAllowedError' ? 'Permiso de micrófono denegado.' : e.name === 'NotFoundError' ? 'No se encontró un micrófono.' : `No se pudo abrir el micrófono (${e.name}).`);
    }
    chunks = []; picoRms = 0;
    rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const duracionMs = Math.round(performance.now() - inicio);
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      const r = { blob, mime: mime.split(';')[0], duracionMs: Math.min(duracionMs, maxMs), silencio: picoRms < 0.02 };
      liberar();
      const fin = resolver; resolver = null;
      if (fin) fin(r); else onAutoFin(r);
    };
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      analizador = ctx.createAnalyser(); analizador.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analizador);
    } catch { /* sin onda: la grabación sigue funcionando */ }
    rec.start(250);
    inicio = performance.now();
    timer = setTimeout(() => { if (rec?.state === 'recording') rec.stop(); }, maxMs);   // tope de 8 s
    medir();
  }

  function finalizar() {
    if (!rec || rec.state !== 'recording') return Promise.reject(new Error('No hay grabación en curso.'));
    return new Promise(ok => { resolver = ok; rec.stop(); });
  }

  function cancelar() {
    if (rec && rec.state === 'recording') { resolver = () => {}; rec.stop(); } else liberar();
    chunks = [];
  }

  return { iniciar, finalizar, cancelar, grabando: () => rec?.state === 'recording' };
}

// ---------------------------------------------------------------------------------------------
// Escucha continua (estilo asistente de voz): el micrófono queda abierto y se detecta la voz por
// energía (VAD). Cada frase se graba sola, se corta tras un silencio y se entrega como segmento.
// Al inicio mide el ruido de fondo para fijar el umbral. pausar() ignora el audio (p. ej. mientras
// la app habla o piensa) sin cerrar el micrófono.
export function crearEscuchaContinua({
  maxMs = 8000, silencioMs = 900, minVozMs = 350, calibracionMs = 800,
  onSegmento = () => {}, onNivel = () => {}, onEstado = () => {},
} = {}) {
  let stream = null, ctx = null, analizador = null, raf = 0, mime = '';
  let rec = null, chunks = [], inicioSeg = 0, ultimaVoz = 0, vozMs = 0, ultimoCuadro = 0;
  let umbral = 0.03, ruido = [], calibrandoHasta = 0, pausado = false, activo = false;

  function estado(e) { onEstado(e); }

  function empezarSegmento(t) {
    chunks = []; inicioSeg = t; ultimaVoz = t; vozMs = 0;
    rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 });
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const mio = rec;
    rec.onstop = () => {
      const duracionMs = Math.min(Math.round(performance.now() - inicioSeg), maxMs);
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      const voz = vozMs;
      if (mio !== rec) return;
      rec = null;
      if (!activo) return;
      if (mio.descartar || voz < minVozMs || blob.size < 1000) { estado(pausado ? 'pausa' : 'escuchando'); return; }
      onSegmento({ blob, mime: mime.split(';')[0], duracionMs, silencio: false });
    };
    rec.start(200);
    estado('oyendo');
  }

  function cortar(descartar = false) {
    if (rec && rec.state === 'recording') { rec.descartar = descartar; rec.stop(); }
  }

  function cuadro() {
    if (!activo) return;
    raf = requestAnimationFrame(cuadro);
    const t = performance.now();
    const datos = new Uint8Array(analizador.fftSize);
    analizador.getByteTimeDomainData(datos);
    let suma = 0;
    for (const v of datos) { const x = (v - 128) / 128; suma += x * x; }
    const rms = Math.sqrt(suma / datos.length);
    const dt = ultimoCuadro ? t - ultimoCuadro : 16; ultimoCuadro = t;
    onNivel(datos, rms, rec ? t - inicioSeg : 0);

    if (t < calibrandoHasta) { ruido.push(rms); return; }
    if (ruido.length) {
      const orden = [...ruido].sort((a, b) => a - b);
      umbral = Math.max(0.02, orden[Math.floor(orden.length / 2)] * 3.5);
      ruido = []; estado('escuchando');
    }
    if (pausado) return;
    const hayVoz = rms >= umbral;
    if (!rec) { if (hayVoz) empezarSegmento(t); return; }
    if (hayVoz) { ultimaVoz = t; vozMs += dt; }
    if (t - ultimaVoz >= silencioMs || t - inicioSeg >= maxMs) cortar();
  }

  async function iniciar() {
    if (activo) return;
    mime = mimeCompatible();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (e) {
      throw new Error(e.name === 'NotAllowedError' ? 'Permiso de micrófono denegado.' : e.name === 'NotFoundError' ? 'No se encontró un micrófono.' : `No se pudo abrir el micrófono (${e.name}).`);
    }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    analizador = ctx.createAnalyser(); analizador.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analizador);
    activo = true; pausado = false; ruido = []; calibrandoHasta = performance.now() + calibracionMs; ultimoCuadro = 0;
    estado('calibrando');
    cuadro();
  }

  function pausar() { pausado = true; cortar(true); estado('pausa'); }
  function reanudar() { if (!activo) return; pausado = false; estado('escuchando'); }

  function detener() {
    activo = false; cancelAnimationFrame(raf);
    if (rec && rec.state === 'recording') { rec.descartar = true; rec.stop(); }
    rec = null;
    stream?.getTracks().forEach(t => t.stop());
    ctx?.close().catch(() => {});
    stream = null; ctx = null; analizador = null;
    estado('apagado');
  }

  return { iniciar, pausar, reanudar, detener, activo: () => activo, umbral: () => umbral };
}
