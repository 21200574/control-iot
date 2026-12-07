// Sincronización del gemelo: decide QUÉ mueve el modelo y CUÁNDO. Sin Three.js ni DOM (probado con node).
//
// DEMO (predeterminado): los comandos de las 4 entradas van solo al simulador; no hay tráfico físico.
// REAL: el modelo NO se mueve por el clic ni por la respuesta HTTP; solo por eventos WSS válidos
//       (movimiento_manual y demo_movimiento) del vehículo seleccionado.
//
// Estados de la pose:
//   simulada    DEMO: la pose es la del simulador.
//   estimada    REAL: se integra con velocidades calibradas; no hay sensores en la unidad.
//   desconocida tras desconexión o error: no se sabe dónde quedó la excavadora física.
//
// Seguridad: pérdida de WSS en REAL = parada visual + DESARMADO (exige rearme manual). Al reconectar
// nunca se reproducen órdenes antiguas.

// ESPEJO: solo observa (Monitoreo): sigue los eventos WSS sin enviar nada.
export const MODOS = Object.freeze({ DEMO: 'DEMO', REAL: 'REAL', ESPEJO: 'ESPEJO' });
export const POSE = Object.freeze({ SIMULADA: 'simulada', ESTIMADA: 'estimada', DESCONOCIDA: 'desconocida' });
const TIPOS_MOVIMIENTO = new Set(['movimiento_manual', 'demo_movimiento']);

export function crearSync({ movimiento, sync, idVehiculo, nombrePorId, ahora = () => performance.now(), onCambio = () => {}, onComando = () => {}, onAviso = () => {} }) {
  let modo = MODOS.DEMO;
  let armado = false;            // REAL habilitado explícitamente y sin fallas
  let pose = POSE.SIMULADA;
  let ultimaFecha = '';          // fecha_hora del último evento aplicado (descarta obsoletos)
  const vistos = [];             // huellas recientes (descarta duplicados)
  let pendienteRender = null;    // marca de recepción del último evento, para medir latencia
  let latenciaMs = null;
  let ultimo = null;             // { nombre, origen, t }

  const estado = () => ({ modo, armado, pose, latenciaMs, ultimo });
  const avisar = () => onCambio(estado());

  function aplicar(nombre, origen, duracionMs) {
    const r = movimiento.iniciar(nombre, ahora(), duracionMs);
    ultimo = { nombre, origen, t: Date.now() };
    onComando({ nombre, origen, ...r });
    avisar();
    return r;
  }

  // ---------------------------------------------------------------- DEMO (local)
  function local(nombre, origen, duracionMs) {
    if (modo !== MODOS.DEMO) return { ok: false, motivo: 'en REAL el modelo solo sigue eventos WSS' };
    return aplicar(nombre, origen, duracionMs);
  }

  // ---------------------------------------------------------------- REAL (eventos WSS)
  function evento(m) {
    if (!m || typeof m !== 'object') return { aplicado: false, motivo: 'evento no válido' };
    if (!TIPOS_MOVIMIENTO.has(m.tipo)) return { aplicado: false, motivo: 'tipo ignorado' };
    if (Number(m.id_vehiculo) !== Number(idVehiculo())) return { aplicado: false, motivo: 'otro vehículo' };
    const nombre = m.comando ? String(m.comando).toUpperCase() : nombrePorId(Number(m.id_comando));
    if (!nombre) return { aplicado: false, motivo: `id_comando desconocido (${m.id_comando})` };
    const huella = `${m.tipo}|${m.id_comando}|${m.fecha_hora ?? ''}|${m.orden ?? ''}`;
    if (vistos.includes(huella)) return { aplicado: false, motivo: 'duplicado' };
    if (m.fecha_hora && ultimaFecha && String(m.fecha_hora) < ultimaFecha) return { aplicado: false, motivo: 'obsoleto' };
    vistos.push(huella);
    if (vistos.length > sync.recordarEventos) vistos.shift();
    if (m.fecha_hora) ultimaFecha = String(m.fecha_hora);

    if (modo === MODOS.DEMO) return { aplicado: false, motivo: 'modo DEMO: el modelo no sigue a la unidad física' };
    if (modo === MODOS.REAL && !armado) return { aplicado: false, motivo: 'REAL desarmado' };
    pendienteRender = ahora();
    const dur = m.tipo === 'demo_movimiento' ? Number(m.duracion_ms) || 0 : 0;   // manual: hasta DETENER o tope
    const r = aplicar(nombre, m.tipo === 'demo_movimiento' ? 'DEMO de la BD (WSS)' : 'WSS', dur);
    return { aplicado: r.ok || Boolean(r.detener), nombre, ...r };
  }

  // Lo llama el visor justo después de dibujar: latencia recepción → render.
  function renderizado() {
    if (pendienteRender === null) return;
    latenciaMs = Math.round(ahora() - pendienteRender);
    pendienteRender = null;
    avisar();
  }

  // ---------------------------------------------------------------- modos y seguridad
  function usarDemo(motivo = 'modo DEMO') {
    movimiento.detenerTodo(motivo);
    modo = MODOS.DEMO; armado = false;
    pose = POSE.SIMULADA;
    avisar();
  }

  // condiciones: { api, wss, catalogo } deben ser true. Devuelve '' si se armó o el motivo si no.
  function armarReal(condiciones) {
    const falta = !condiciones.api ? 'la API no responde' : !condiciones.wss ? 'el WebSocket no está en línea'
      : !condiciones.catalogo ? 'el catálogo no tiene DETENER' : '';
    if (falta) { onAviso(`No se habilitó REAL: ${falta}.`); return falta; }
    movimiento.detenerTodo('cambio a REAL');
    modo = MODOS.REAL; armado = true;
    // Sin telemetría no se conoce la pose física: se parte de la pose que el usuario dejó alineada.
    if (pose !== POSE.DESCONOCIDA) pose = POSE.ESTIMADA;
    ultimaFecha = '';
    avisar();
    return '';
  }

  // Solo observar a la unidad (Monitoreo): sigue eventos WSS; no hay entradas ni envío.
  function espejo() {
    movimiento.detenerTodo('modo espejo');
    modo = MODOS.ESPEJO; armado = false;
    if (pose !== POSE.DESCONOCIDA) pose = POSE.ESTIMADA;
    ultimaFecha = '';
    avisar();
  }

  // Pérdida de WSS / red / API en REAL: parada visual, desarme y pose desconocida.
  function falla(motivo) {
    movimiento.detenerTodo(motivo);
    if (modo === MODOS.ESPEJO) { pose = POSE.DESCONOCIDA; avisar(); return; }
    if (modo === MODOS.REAL) {
      armado = false;
      pose = POSE.DESCONOCIDA;
      onAviso(`REAL desarmado: ${motivo}. Revisa la excavadora; puede no haber recibido DETENER.`);
    }
    avisar();
  }

  // El usuario coloca la excavadora en la pose inicial y lo confirma (reset VISUAL, no físico).
  function alinearPose() {
    movimiento.reiniciarPose();
    pose = modo === MODOS.DEMO ? POSE.SIMULADA : POSE.ESTIMADA;
    avisar();
  }

  return { local, evento, renderizado, usarDemo, armarReal, espejo, falla, alinearPose, estado };
}
