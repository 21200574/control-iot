// Controlador de comandos: filtro temporal, arbitraje y seguridad. SIN DOM y sin red propia.
// El envío real lo hace un adaptador inyectado (enviar), que en CONTROL puede reutilizar su cliente REST.
//
// Estados: DESARMADO (no se mueve nada) · LOCAL (habilitación mantenida en simulación) ·
// ARMADO (habilitación mantenida con envío real) · ENVIANDO (solicitud en vuelo) · ERROR (rearme manual).
//
// Reglas:
//  * Solo se procesa mientras se mantiene presionada la habilitación (LOCAL o ARMADO).
//  * Un candidato debe mantenerse estableMs; no se envía por muestra de sensor.
//  * Un solo movimiento activo; al cambiar de familia se envía DETENER antes.
//  * Neutral estable = DETENER. Conflicto (dos ejes a la vez) = DETENER.
//  * Datos inválidos durante perdidaMs = desarme con STOP.
//  * Sacudida: suspende la orientación; envía la pala como pulso (pulsoMs) seguido de DETENER y
//    exige volver a neutral antes de aceptar otra inclinación o rotación.
//  * DETENER es prioritario: invalida la cola y las respuestas tardías (generación).
//  * Tras un error no se reenvía nada; hace falta rearme manual.

export const ESTADOS = Object.freeze({
  DESARMADO: 'DESARMADO', LOCAL: 'LOCAL', ARMADO: 'ARMADO', ENVIANDO: 'ENVIANDO', ERROR: 'ERROR',
});

export function crearControlador({
  config, enviar, onEstado = () => {}, onComando = () => {}, onAviso = () => {},
  programar = (fn, ms) => setTimeout(fn, ms), cancelar = id => clearTimeout(id),
}) {
  let estado = ESTADOS.DESARMADO;
  let activo = null;                 // movimiento activo (clave) o null
  let candidato = { clave: null, desde: 0 };
  let invalidoDesde = null;
  let requiereNeutral = true;        // tras armar, una sacudida o un STOP de seguridad
  let neutralDesde = null;
  let enVuelo = 0, gen = 0, cola = [], deteniendo = false;
  let pulso = null;                  // temporizador del pulso de la pala
  let manual = null;                 // botón táctil mantenido (cabina/pala) o null

  const real = () => estado === ESTADOS.ARMADO || estado === ESTADOS.ENVIANDO;
  const procesando = () => estado === ESTADOS.LOCAL || real();
  const unaVez = clave => (config.UNA_VEZ ?? []).includes(clave);
  const famDe = clave => config.FAMILIA[clave] ?? null;
  const avisar = () => onEstado({ estado, activo, candidato: candidato.clave, requiereNeutral });
  const cambiar = nuevo => { if (nuevo !== estado) { estado = nuevo; avisar(); } };
  const limpiarPulso = () => { if (pulso !== null) { cancelar(pulso); pulso = null; } };

  const tras = clave => {
    if (clave === 'detener') activo = null;
    else if (!unaVez(clave)) activo = clave;
  };

  async function emitir(clave, motivo, simulado = !real()) {
    const g = gen;
    if (simulado) { tras(clave); onComando({ tipo: 'simulado', clave, motivo }); avisar(); return; }
    onComando({ tipo: 'solicitado', clave, motivo });
    enVuelo++; if (estado === ESTADOS.ARMADO) cambiar(ESTADOS.ENVIANDO);
    try {
      const respuesta = await enviar(clave);
      if (g !== gen) return onComando({ tipo: 'ignorado', clave, motivo: 'respuesta tardía tras DETENER/falla' });
      tras(clave);
      onComando({ tipo: 'aceptado', clave, respuesta });
    } catch (e) {
      if (g !== gen) return onComando({ tipo: 'ignorado', clave, motivo: 'error tardío tras DETENER/falla' });
      onComando({ tipo: 'error', clave, error: e?.message ?? String(e) });
      throw e;
    } finally {
      enVuelo = Math.max(0, enVuelo - 1);
      if (estado === ESTADOS.ENVIANDO && enVuelo === 0) cambiar(ESTADOS.ARMADO); else avisar();
    }
  }

  async function correrCola() {
    while (cola.length) {
      const g = gen;
      const [clave, motivo, alTerminar] = cola.shift();
      try { await emitir(clave, motivo); }
      catch (e) { cola = []; fallar(e?.message ?? 'error de envío'); return; }
      if (g !== gen) return;
      alTerminar?.();
    }
  }

  function ordenar(clave, motivo, alTerminar) {
    cola = [];
    if (activo && famDe(activo) !== famDe(clave)) cola.push(['detener', 'cambio de mecanismo']);
    cola.push([clave, motivo, alTerminar]);
    correrCola();
  }

  // ------------------------------------------------------------ DETENER (prioritario)
  function detener(motivo = 'botón DETENER', { seguridad = true, siHayMovimiento = false } = {}) {
    if (siHayMovimiento && activo === null && enVuelo === 0) return false;
    gen++; cola = []; limpiarPulso();
    candidato = { clave: null, desde: 0 };
    if (seguridad) { requiereNeutral = true; neutralDesde = null; }
    if (!procesando()) { onAviso(`DETENER (${motivo}) con la habilitación suelta`); avisar(); return true; }
    deteniendo = true;
    emitir('detener', motivo)
      .catch(e => fallar(e?.message ?? 'error al detener'))
      .finally(() => { deteniendo = false; });
    return true;
  }

  // ------------------------------------------------------------ armado y fallas
  function reiniciarSesion() {
    gen++; cola = []; limpiarPulso(); activo = null; manual = null;
    candidato = { clave: null, desde: 0 }; invalidoDesde = null;
    requiereNeutral = true; neutralDesde = null;
  }

  // Se llama al PRESIONAR la habilitación (la app comprueba antes que el teléfono esté en neutral).
  function iniciarLocal() { if (estado === ESTADOS.ERROR) return false; reiniciarSesion(); cambiar(ESTADOS.LOCAL); return true; }
  function armar() { if (estado === ESTADOS.ERROR) return false; reiniciarSesion(); cambiar(ESTADOS.ARMADO); return true; }

  // Al SOLTAR la habilitación, ocultar la pantalla, perder datos o cambiar de modo.
  function desarmar(motivo = 'habilitación suelta') {
    if (estado === ESTADOS.ERROR || estado === ESTADOS.DESARMADO) { avisar(); return; }
    const habiaEnvio = real();
    const pendiente = activo !== null || enVuelo > 0 || pulso !== null;
    reiniciarSesion();
    if (habiaEnvio && pendiente) {
      enviar('detener').then(
        () => onComando({ tipo: 'aceptado', clave: 'detener', respuesta: null, motivo }),
        e => onComando({ tipo: 'error', clave: 'detener', error: `STOP al desarmar no confirmado: ${e?.message ?? e}` }),
      );
    } else if (!habiaEnvio && pendiente) {
      onComando({ tipo: 'simulado', clave: 'detener', motivo });
    }
    cambiar(ESTADOS.DESARMADO);
    onAviso(`Desarmado: ${motivo}`);
  }

  // Falla de HTTP/WSS/red: desarma, descarta todo y exige rearme manual. STOP solo si hay canal.
  function fallar(motivo) {
    const habiaEnvio = real();
    reiniciarSesion(); enVuelo = 0;
    if (habiaEnvio) {
      enviar('detener').then(
        () => onComando({ tipo: 'aceptado', clave: 'detener', respuesta: null, motivo: 'STOP tras falla' }),
        () => onComando({ tipo: 'error', clave: 'detener', error: 'No se pudo confirmar el STOP tras la falla (sin red o API caída)' }),
      );
    }
    cambiar(ESTADOS.ERROR);
    onAviso(`ERROR: ${motivo}. Rearma manualmente.`);
  }

  function reiniciar() { reiniciarSesion(); enVuelo = 0; cambiar(ESTADOS.DESARMADO); }

  // ------------------------------------------------------------ sacudida (pulso de la pala)
  function sacudida(direccion, t) {
    const clave = direccion === 'arriba' ? 'pala_subir' : 'pala_bajar';
    requiereNeutral = true; neutralDesde = null; candidato = { clave: null, desde: t };
    limpiarPulso();
    ordenar(clave, `sacudida hacia ${direccion}`, () => {
      const g = gen;
      // Pulso simulado: la pala se mueve pulsoMs y luego DETENER. En el vehículo real, la
      // temporización y el watchdog deben garantizarse en el dispositivo.
      pulso = programar(() => {
        pulso = null;
        if (g !== gen || activo !== clave || !procesando()) return;
        deteniendo = true;
        emitir('detener', `fin del pulso de ${config.SACUDIDA.pulsoMs} ms`)
          .catch(e => fallar(e?.message ?? 'error al detener'))
          .finally(() => { deteniendo = false; });
      }, config.SACUDIDA.pulsoMs);
    });
  }

  // ------------------------------------------------------------ bucle de muestras
  // muestra = { t, valido, orientacion: clave | null | 'conflicto' | 'invalido', sacudida: { evento, enCurso } }
  function actualizar({ t, valido, orientacion, sacudida: s = {} }) {
    if (!procesando()) return;
    if (manual) return;                                       // manda el botón táctil mantenido
    const { estableMs, perdidaMs } = config.CONTROL;

    // 1) Datos inválidos o atrasados
    if (!valido || orientacion === 'invalido') {
      invalidoDesde ??= t;
      if (t - invalidoDesde >= perdidaMs) desarmar('datos de sensor inválidos o atrasados');
      return;
    }
    invalidoDesde = null;

    // 2) Sacudida reconocida: tiene prioridad sobre la orientación
    if (s.evento) { sacudida(s.evento, t); return; }
    if (s.enCurso || pulso !== null) return;                  // orientación suspendida

    // 3) Conflicto entre ejes
    if (orientacion === 'conflicto') {
      if (!deteniendo && (activo !== null || enVuelo > 0)) detener('conflicto: dos movimientos a la vez');
      candidato = { clave: null, desde: t };
      return;
    }

    // 4) Exigir neutral estable antes de aceptar movimientos
    if (requiereNeutral) {
      if (orientacion === null) {
        neutralDesde ??= t;
        if (t - neutralDesde >= estableMs) { requiereNeutral = false; neutralDesde = null; avisar(); }
      } else neutralDesde = null;
      return;
    }

    // 5) Estabilidad
    if (orientacion !== candidato.clave) { candidato = { clave: orientacion, desde: t }; avisar(); return; }
    if (t - candidato.desde < estableMs) return;
    if (orientacion === activo) return;

    // 6) Transición estable
    if (orientacion === null) {
      if (activo !== null && !deteniendo) detener('posición neutral', { seguridad: false, siHayMovimiento: true });
      return;
    }
    if (enVuelo > 0) return;
    ordenar(orientacion, 'movimiento estable del teléfono');
  }

  // Botones táctiles (luz, silencio, demo): una orden por pulsación.
  // simulado = true en modo local; no requiere mantener la habilitación.
  async function accion(clave, { simulado }) {
    if (estado === ESTADOS.ERROR) { onAviso('Rearma antes de usar los botones.'); return; }
    try { await emitir(clave, 'botón táctil', simulado); }
    catch (e) {
      // Con la habilitación presionada, un error HTTP desarma como cualquier otro; si no, solo se avisa.
      if (procesando()) fallar(e?.message ?? 'error de envío');
      else onAviso(`No se pudo ejecutar ${clave}: ${e?.message ?? e}`);
    }
  }

  // Botones de «mantener presionado» (cabina y pala): mueven mientras se presionan, sin depender
  // de los sensores. Se llama después de armar (o iniciar local) desde la app.
  function iniciarManual(clave) {
    if (!procesando()) return false;
    limpiarPulso();
    manual = clave; candidato = { clave: null, desde: 0 };
    ordenar(clave, 'botón mantenido');
    return true;
  }
  // Al soltar el botón cuando la habilitación de sensores sigue presionada: DETENER y exigir neutral.
  function finManual() {
    if (!manual) return;
    manual = null;
    detener('botón soltado');
  }

  return {
    iniciarManual, finManual,
    actualizar, detener, desarmar, fallar, reiniciar, armar, iniciarLocal, accion,
    obtener: () => ({ estado, activo, candidato: candidato.clave, requiereNeutral, enVuelo, manual }),
  };
}
