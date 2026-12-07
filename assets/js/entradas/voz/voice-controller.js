// Controlador de voz: validación de la propuesta de IA, confirmación y arbitraje. SIN DOM y sin red propia.
//
// Estados: DESARMADO · GRABANDO · INTERPRETANDO · PROPUESTA · CONFIRMADO · ERROR
// Reglas:
//  * La IA solo propone; cada propuesta vigente exige confirmación explícita (vence a los vigenciaMs).
//  * La propuesta se valida OTRA VEZ aquí (tipo, catálogo real y rango 500–1000 ms), sin confiar en el modelo.
//  * Una sola orden por confirmación; un solo movimiento activo; pulso limitado y DETENER al terminar.
//  * DETENER es directo, sin IA, e invalida propuestas y respuestas tardías.
//  * Error de IA/HTTP/WSS, 429, timeout o JSON inválido: invalida la propuesta, desarma (STOP si hay
//    movimiento y canal) y exige rearme manual. Nunca se reenvía nada automáticamente.

export const ESTADOS_VOZ = Object.freeze({
  DESARMADO: 'DESARMADO', GRABANDO: 'GRABANDO', INTERPRETANDO: 'INTERPRETANDO',
  PROPUESTA: 'PROPUESTA', CONFIRMADO: 'CONFIRMADO', ERROR: 'ERROR',
});

const SIN_PULSO = new Set(['DETENER', 'LUZ_ENCENDER', 'LUZ_APAGAR', 'SILENCIO_ACTIVAR', 'SILENCIO_DESACTIVAR']);
export const normalizarCodigo = c => String(c).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase().replace(/[\s-]+/g, '_');

// Valida la propuesta recibida. permitidos: Set de códigos reales (normalizados). Devuelve { ok, ... } o { ok:false, motivo }.
export function validarPropuesta(p, { permitidos, durMin = 500, durMax = 1000 }) {
  const no = motivo => ({ ok: false, motivo, transcripcion: typeof p?.transcripcion === 'string' ? p.transcripcion.slice(0, 300) : '' });
  if (!p || typeof p !== 'object' || Array.isArray(p)) return no('respuesta sin formato de objeto');
  if (typeof p.valido !== 'boolean') return no('campo «valido» inválido');
  if (typeof p.transcripcion !== 'string') return no('campo «transcripcion» inválido');
  if (!p.valido) return no(typeof p.motivo === 'string' && p.motivo ? p.motivo : 'la IA no reconoció una orden única y clara');
  if (typeof p.codigo !== 'string' || !p.codigo) return no('la propuesta no trae código');
  if (!Number.isInteger(p.duracion_ms)) return no('campo «duracion_ms» inválido');
  const codigo = normalizarCodigo(p.codigo);
  if (codigo === 'DEMO' || !permitidos.has(codigo)) return no(`código «${p.codigo}» fuera del catálogo real`);
  const pulso = !SIN_PULSO.has(codigo);
  if (pulso && (p.duracion_ms < durMin || p.duracion_ms > durMax)) return no(`duración ${p.duracion_ms} ms fuera de ${durMin}–${durMax} ms`);
  return { ok: true, codigo, duracion_ms: pulso ? p.duracion_ms : 0, transcripcion: p.transcripcion.slice(0, 300) };
}

export function crearControladorVoz({
  config, enviar, claveDe, onEstado = () => {}, onEvento = () => {},
  programar = (fn, ms) => setTimeout(fn, ms), cancelar: cancelarTimer = id => clearTimeout(id), ahora = () => performance.now(),
}) {
  let estado = ESTADOS_VOZ.DESARMADO;
  let propuesta = null;        // { codigo, clave, duracion_ms, transcripcion, expira }
  let activo = null;           // clave en movimiento
  let gen = 0, pulso = null, vence = null, real = false;

  const avisar = () => onEstado({ estado, propuesta, activo });
  const cambiar = e => { estado = e; avisar(); };
  const limpiarTimers = () => {
    if (pulso !== null) { cancelarTimer(pulso); pulso = null; }
    if (vence !== null) { cancelarTimer(vence); vence = null; }
  };

  async function mandar(clave, motivo) {
    const g = gen;
    if (!real) { onEvento({ tipo: 'simulado', clave, motivo }); return; }
    onEvento({ tipo: 'solicitado', clave, motivo });
    try {
      const r = await enviar(clave);
      if (g !== gen) { onEvento({ tipo: 'ignorado', clave, motivo: 'respuesta tardía tras DETENER/falla' }); return; }
      onEvento({ tipo: 'aceptado', clave, respuesta: r });
    } catch (e) {
      if (g !== gen) { onEvento({ tipo: 'ignorado', clave, motivo: 'error tardío' }); return; }
      onEvento({ tipo: 'error', clave, error: e?.message ?? String(e) });
      throw e;
    }
  }

  function grabar() {
    if (estado === ESTADOS_VOZ.ERROR) return false;
    if (estado === ESTADOS_VOZ.CONFIRMADO) return false;          // espera a que termine el movimiento
    gen++; limpiarTimers(); propuesta = null;
    cambiar(ESTADOS_VOZ.GRABANDO); return true;
  }

  function interpretando() {
    if (![ESTADOS_VOZ.GRABANDO, ESTADOS_VOZ.DESARMADO, ESTADOS_VOZ.PROPUESTA].includes(estado)) return false;
    gen++; propuesta = null; limpiarTimers();
    cambiar(ESTADOS_VOZ.INTERPRETANDO); return gen;
  }

  // Respuesta del servicio de IA. g = generación devuelta por interpretando() (descarta respuestas viejas).
  function recibir(p, g) {
    if (g !== gen || estado !== ESTADOS_VOZ.INTERPRETANDO) { onEvento({ tipo: 'ignorado', clave: null, motivo: 'propuesta vieja descartada' }); return null; }
    const v = validarPropuesta(p, { permitidos: config.permitidos(), durMin: config.durMin, durMax: config.durMax });
    if (!v.ok) { onEvento({ tipo: 'rechazo', motivo: v.motivo, transcripcion: v.transcripcion }); cambiar(ESTADOS_VOZ.DESARMADO); return null; }
    const clave = claveDe(v.codigo);
    if (!clave) { onEvento({ tipo: 'rechazo', motivo: `«${v.codigo}» no existe en el catálogo real cargado`, transcripcion: v.transcripcion }); cambiar(ESTADOS_VOZ.DESARMADO); return null; }
    propuesta = { ...v, clave, expira: ahora() + config.vigenciaMs };
    const mia = gen;
    vence = programar(() => { vence = null; if (mia === gen && estado === ESTADOS_VOZ.PROPUESTA) cancelar('la propuesta venció sin confirmarse'); }, config.vigenciaMs);
    cambiar(ESTADOS_VOZ.PROPUESTA);
    return propuesta;
  }

  // Confirmación explícita. enviarReal = true solo con el envío real habilitado.
  async function confirmar({ enviarReal }) {
    if (estado !== ESTADOS_VOZ.PROPUESTA || !propuesta) return false;
    if (ahora() > propuesta.expira) { cancelar('la propuesta venció'); return false; }
    const p = propuesta; propuesta = null;
    if (vence !== null) { cancelarTimer(vence); vence = null; }
    real = enviarReal; gen++;
    const g = gen;
    cambiar(ESTADOS_VOZ.CONFIRMADO);
    try {
      if (activo && p.clave !== 'detener') { await mandar('detener', 'un movimiento a la vez'); activo = null; }
      if (g !== gen) return false;
      await mandar(p.clave, `voz: «${p.transcripcion}»`);
    } catch (e) { fallar(e?.message ?? 'error al enviar'); return false; }
    if (g !== gen) return false;
    if (p.duracion_ms > 0) {
      activo = p.clave; avisar();
      // Pulso limitado: DETENER al terminar. En el vehículo real, el watchdog debe estar en el dispositivo.
      pulso = programar(async () => {
        pulso = null;
        if (g !== gen) return;
        try { await mandar('detener', `fin del pulso de ${p.duracion_ms} ms`); activo = null; if (g === gen) cambiar(ESTADOS_VOZ.DESARMADO); }
        catch (e) { fallar(e?.message ?? 'error al detener'); }
      }, p.duracion_ms);
    } else { activo = null; cambiar(ESTADOS_VOZ.DESARMADO); }
    return true;
  }

  function cancelar(motivo = 'cancelado') {
    if (estado === ESTADOS_VOZ.ERROR) return;
    const habia = estado;
    gen++; propuesta = null;
    if (vence !== null) { cancelarTimer(vence); vence = null; }
    if (habia === ESTADOS_VOZ.CONFIRMADO || activo) { detener(motivo); return; }
    onEvento({ tipo: 'cancelado', motivo });
    cambiar(ESTADOS_VOZ.DESARMADO);
  }

  // STOP directo, sin IA. enviarReal decide si va por REST (con envío real) o se simula.
  async function detener(motivo = 'botón DETENER', { enviarReal = real } = {}) {
    gen++; limpiarTimers(); propuesta = null;
    const g = gen;
    real = enviarReal;
    const previo = estado;
    activo = null;
    if (previo !== ESTADOS_VOZ.ERROR) cambiar(ESTADOS_VOZ.DESARMADO);
    try { await mandar('detener', motivo); }
    catch (e) { if (g === gen && previo !== ESTADOS_VOZ.ERROR) fallar(e?.message ?? 'error al detener'); }
  }

  function fallar(motivo) {
    const habiaMovimiento = activo !== null || estado === ESTADOS_VOZ.CONFIRMADO;
    gen++; limpiarTimers(); propuesta = null; activo = null;
    if (habiaMovimiento && real) {
      enviar('detener').then(
        () => onEvento({ tipo: 'aceptado', clave: 'detener', motivo: 'STOP tras falla' }),
        () => onEvento({ tipo: 'error', clave: 'detener', error: 'No se pudo confirmar el STOP (sin red o API caída)' }),
      );
    }
    onEvento({ tipo: 'falla', motivo });
    cambiar(ESTADOS_VOZ.ERROR);
  }

  function reiniciar() { gen++; limpiarTimers(); propuesta = null; activo = null; cambiar(ESTADOS_VOZ.DESARMADO); }

  return {
    grabar, interpretando, recibir, confirmar, cancelar, detener, fallar, reiniciar,
    obtener: () => ({ estado, propuesta, activo }),
  };
}
