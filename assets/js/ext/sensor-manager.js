// Gestor de sensores: permisos, listeners de deviceorientation y devicemotion, marcas de tiempo
// monotónicas y detección de datos atrasados. Las lecturas se procesan solo en el teléfono:
// nunca se envían al servidor.

export function disponibilidad() {
  if (!window.isSecureContext) return 'Los sensores exigen HTTPS (o localhost).';
  if (typeof window.DeviceOrientationEvent === 'undefined') return 'Este navegador no ofrece DeviceOrientationEvent.';
  if (typeof window.DeviceMotionEvent === 'undefined') return 'Este navegador no ofrece DeviceMotionEvent.';
  return '';
}

// iOS 13+ exige requestPermission desde un gesto del usuario (clic). Android no lo necesita.
async function pedirPermiso(Api) {
  if (typeof Api?.requestPermission !== 'function') return 'granted';
  try { return await Api.requestPermission(); } catch { return 'denied'; }
}

export function anguloPantalla() {
  const o = screen.orientation;
  if (o && typeof o.angle === 'number') return o.angle;
  return typeof window.orientation === 'number' ? window.orientation : 0;
}

const vec = v => (v ? { x: v.x, y: v.y, z: v.z } : null);

export function crearSensores({ onMuestra, onEstado }) {
  let activo = false;
  const ultima = { orientacion: null, movimiento: null };

  function alOrientar(e) {
    ultima.orientacion = { t: performance.now(), alpha: e.alpha, beta: e.beta, gamma: e.gamma, absoluta: Boolean(e.absolute) };
    emitir();
  }

  function alMover(e) {
    ultima.movimiento = {
      t: performance.now(),
      acel: vec(e.acceleration),                       // m/s² sin gravedad (puede ser null)
      acelG: vec(e.accelerationIncludingGravity),      // m/s² con gravedad
      rotacion: e.rotationRate ? { alpha: e.rotationRate.alpha, beta: e.rotationRate.beta, gamma: e.rotationRate.gamma } : null, // °/s
      intervalo: e.interval,
    };
    emitir();
  }

  function emitir() { onMuestra({ orientacion: ultima.orientacion, movimiento: ultima.movimiento, pantalla: anguloPantalla(), t: performance.now() }); }

  async function activar() {
    const problema = disponibilidad();
    if (problema) throw new Error(problema);
    const [po, pm] = await Promise.all([pedirPermiso(window.DeviceOrientationEvent), pedirPermiso(window.DeviceMotionEvent)]);
    if (po !== 'granted' || pm !== 'granted') throw new Error('Permiso de sensores denegado. Habilítalo en el navegador y vuelve a intentarlo.');
    window.addEventListener('deviceorientation', alOrientar);
    window.addEventListener('devicemotion', alMover);
    activo = true;
    onEstado('esperando');
    // Algunos navegadores de escritorio tienen la API pero nunca envían datos.
    await new Promise(r => setTimeout(r, 1500));
    if (!activo) return;
    const llega = ultima.orientacion && Number.isFinite(ultima.orientacion.beta);
    if (!llega) {
      desactivar();
      throw new Error('El dispositivo no entrega lecturas de orientación (¿es una computadora?). Usa el simulador de escritorio.');
    }
    onEstado('activo');
    try { await screen.orientation?.lock?.('portrait'); } catch { /* solo funciona en pantalla completa */ }
  }

  function desactivar() {
    window.removeEventListener('deviceorientation', alOrientar);
    window.removeEventListener('devicemotion', alMover);
    activo = false;
    ultima.orientacion = ultima.movimiento = null;
    onEstado('inactivo');
  }

  return { activar, desactivar, activo: () => activo };
}
