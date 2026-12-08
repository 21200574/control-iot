// Controlador de comandos: filtro temporal, arbitraje y seguridad. SIN DOM y sin red propia.
// El envío real lo hace un adaptador inyectado (enviar), que en CONTROL puede reutilizar su cliente REST.
//
// Estados: DESARMADO (solo muestra gestos) · LOCAL (simula comandos) · ARMADO (envío real habilitado,
// en reposo) · ENVIANDO (hay una solicitud en vuelo) · ERROR (falló algo; exige rearme manual).
//
// Reglas de seguridad:
//  * Un gesto debe mantenerse estableMs antes de confirmarse; no se envía por fotograma.
//  * Un solo movimiento activo. Conflicto (las dos manos piden algo) = DETENER.
//  * Pérdida/ambigüedad de la mano que manda durante perdidaMs = DETENER.
//  * Ambos puños y el botón DETENER son inmediatos y tienen prioridad.
//  * Tras un DETENER de seguridad hay que volver a reposo antes de aceptar otro gesto.
//  * Las respuestas tardías de solicitudes anteriores a un DETENER se ignoran.
//  * Ante un error se desarma, se descartan órdenes pendientes y NO se reenvía nada al reconectar.

import { ambosPunos } from './gesture-engine.js?v=20';

export const ESTADOS = Object.freeze({
  DESARMADO: 'DESARMADO', LOCAL: 'LOCAL', ARMADO: 'ARMADO', ENVIANDO: 'ENVIANDO', ERROR: 'ERROR',
});

export function crearControlador({ config, enviar, onEstado = () => {}, onComando = () => {}, onAviso = () => {} }) {
  const claveDe = (mano, g) => (g && !g.ambiguo ? config.GESTO_A_CLAVE[mano][g.gesto] ?? null : null);
  const unaVez = clave => (config.UNA_VEZ ?? []).includes(clave);
  const comboDe = (izq, der) => (izq && der && !izq.ambiguo && !der.ambiguo
    ? config.COMBOS?.[`${izq.gesto}+${der.gesto}`] ?? null : null);
  // Tras un comando: las acciones de una vez no quedan «activas»; DETENER limpia el movimiento.
  const tras = (clave, mano) => {
    if (clave === 'detener') { activo = null; manoActiva = null; }
    else if (!unaVez(clave)) { activo = clave; manoActiva = mano; }
  };

  let estado = ESTADOS.DESARMADO;
  let activo = null;               // clave del movimiento activo (o null)
  let manoActiva = null;           // 'izquierda' | 'derecha' que lo ordenó
  let candidato = { clave: null, desde: 0 };
  let problemaDesde = null;        // desde cuándo falta/está ambigua la mano que manda
  let bloqueado = false;           // tras un DETENER de seguridad: espera a que vuelvan a reposo
  let reposoDesde = null;
  let enVuelo = 0;
  let gen = 0;                     // cada DETENER/falla incrementa: invalida respuestas tardías
  let cola = [];
  let deteniendo = false;          // hay un DETENER en vuelo: los disparos automáticos no lo repiten
  let disparado = null;            // última acción de una sola vez (luz/silencio/demo) ya enviada

  const cambiar = nuevo => { if (nuevo !== estado) { estado = nuevo; avisarEstado(); } };
  const avisarEstado = () => onEstado({ estado, activo, candidato: candidato.clave, bloqueado });
  const real = () => estado === ESTADOS.ARMADO || estado === ESTADOS.ENVIANDO;
  const procesando = () => estado === ESTADOS.LOCAL || real();

  // ---------------------------------------------------------------- envío
  async function emitir(clave, mano, motivo) {
    const g = gen;
    if (!real()) {                                   // modo local: se simula sin tocar la red
      tras(clave, mano);
      onComando({ tipo: 'simulado', clave, motivo });
      avisarEstado();
      return;
    }
    onComando({ tipo: 'solicitado', clave, motivo });
    enVuelo++; cambiar(ESTADOS.ENVIANDO);
    try {
      const respuesta = await enviar(clave);
      if (g !== gen) return onComando({ tipo: 'ignorado', clave, motivo: 'respuesta tardía tras DETENER/falla' });
      tras(clave, mano);
      onComando({ tipo: 'aceptado', clave, respuesta });
    } catch (e) {
      if (g !== gen) return onComando({ tipo: 'ignorado', clave, motivo: 'error tardío tras DETENER/falla' });
      onComando({ tipo: 'error', clave, error: e?.message ?? String(e) });
      throw e;
    } finally {
      enVuelo = Math.max(0, enVuelo - 1);
      if (estado === ESTADOS.ENVIANDO && enVuelo === 0) cambiar(ESTADOS.ARMADO);
      else avisarEstado();
    }
  }

  async function correrCola() {
    while (cola.length) {
      const g = gen;
      const [clave, mano, motivo] = cola.shift();
      try { await emitir(clave, mano, motivo); }
      catch (e) { cola = []; fallar(e?.message ?? 'error de envío'); return; }
      if (g !== gen) return;
    }
  }

  const famDe = clave => config.FAMILIA[clave] ?? null;

  function ordenar(clave, mano, motivo) {
    cola = [];
    if (activo && famDe(activo) !== famDe(clave)) cola.push(['detener', null, 'cambio de familia']);
    cola.push([clave, mano, motivo]);
    activo = real() ? activo : null;
    correrCola();
  }

  // ---------------------------------------------------------------- DETENER (prioritario)
  function detener(motivo = 'botón DETENER', { forzar = true, seguridad = true } = {}) {
    if (!procesando() && !forzar) return false;
    if (!forzar && activo === null && enVuelo === 0) return false;
    gen++; cola = [];                                   // invalida respuestas y órdenes pendientes
    candidato = { clave: null, desde: 0 };
    problemaDesde = null;
    if (seguridad) { bloqueado = true; reposoDesde = null; }
    if (!procesando()) { onAviso(`DETENER (${motivo}) con el envío deshabilitado`); avisarEstado(); return true; }
    // Se emite aunque haya una solicitud en vuelo: su respuesta tardía se ignora por la generación.
    deteniendo = true;
    emitir('detener', null, motivo)
      .catch(e => fallar(e?.message ?? 'error al detener'))
      .finally(() => { deteniendo = false; });
    return true;
  }

  // ---------------------------------------------------------------- armado y fallas
  function iniciarLocal() {
    if (estado === ESTADOS.ERROR) return false;
    gen++; cola = []; activo = null; manoActiva = null; bloqueado = true; reposoDesde = null;
    cambiar(ESTADOS.LOCAL); return true;
  }

  function armar() {
    if (estado === ESTADOS.ERROR) return false;
    gen++; cola = []; activo = null; manoActiva = null; bloqueado = true; reposoDesde = null;
    cambiar(ESTADOS.ARMADO); return true;
  }

  // Desarma (cámara cerrada, página oculta, envío deshabilitado...). Pide STOP si el envío era real.
  function desarmar(motivo = 'desarmado') {
    const habiaEnvio = real();
    const pendiente = activo !== null || enVuelo > 0;
    gen++; cola = []; candidato = { clave: null, desde: 0 }; problemaDesde = null;
    if (habiaEnvio && pendiente) {
      enviar('detener').then(
        () => onComando({ tipo: 'aceptado', clave: 'detener', respuesta: null, motivo }),
        e => onComando({ tipo: 'error', clave: 'detener', error: `STOP al desarmar no confirmado: ${e?.message ?? e}` }),
      );
    }
    activo = null; manoActiva = null; bloqueado = true; reposoDesde = null;
    cambiar(ESTADOS.DESARMADO);
    onAviso(`Desarmado: ${motivo}`);
  }

  // Falla de HTTP/WSS/red: se desarma, se descarta todo y se exige rearme manual.
  function fallar(motivo) {
    const habiaEnvio = real();
    gen++; cola = []; candidato = { clave: null, desde: 0 }; problemaDesde = null;
    if (habiaEnvio) {
      // Mejor esfuerzo: solo sirve si el REST sigue accesible. No se promete detención física.
      enviar('detener').then(
        () => onComando({ tipo: 'aceptado', clave: 'detener', respuesta: null, motivo: 'STOP tras falla' }),
        () => onComando({ tipo: 'error', clave: 'detener', error: 'No se pudo confirmar el STOP tras la falla (sin red o API caída)' }),
      );
    }
    activo = null; manoActiva = null; bloqueado = true; reposoDesde = null; enVuelo = 0;
    cambiar(ESTADOS.ERROR);
    onAviso(`ERROR: ${motivo}. Rearma manualmente.`);
  }

  // Rearme manual tras ERROR: vuelve a DESARMADO; después se elige LOCAL o ARMADO.
  function reiniciar() {
    gen++; cola = []; activo = null; manoActiva = null; candidato = { clave: null, desde: 0 };
    bloqueado = true; reposoDesde = null; enVuelo = 0;
    cambiar(ESTADOS.DESARMADO);
  }

  // ---------------------------------------------------------------- bucle de fotogramas
  // frame = { t (ms), izquierda, derecha }: cada mano es null (no visible) o el resultado de clasificarMano().
  function actualizar(frame) {
    if (!procesando()) return;
    const { t, izquierda, derecha } = frame;
    const { estableMs, perdidaMs } = config.CONTROL;      // se leen en cada fotograma: son ajustables en vivo

    // 1) Ambos puños: DETENER inmediato.
    const puedeAuto = () => !deteniendo && (activo !== null || enVuelo > 0 || !bloqueado);
    if (ambosPunos(izquierda, derecha)) { if (puedeAuto()) detener('ambos puños'); return; }

    // 2) Pérdida o ambigüedad de la mano que manda el movimiento activo.
    if (activo && manoActiva) {
      const g = manoActiva === 'izquierda' ? izquierda : derecha;
      const mala = !g || g.ambiguo;
      if (mala) {
        problemaDesde ??= t;
        if (t - problemaDesde >= perdidaMs) { if (puedeAuto()) detener(g ? 'gesto ambiguo' : 'pérdida de seguimiento'); return; }
      } else problemaDesde = null;
    } else problemaDesde = null;

    // 3) Candidato del fotograma
    const combo = comboDe(izquierda, derecha);
    const cI = claveDe('izquierda', izquierda), cD = claveDe('derecha', derecha);
    if (!combo && cI && cD) { if (puedeAuto()) detener('conflicto: ambas manos piden movimiento'); return; }
    const cand = combo ?? cI ?? cD ?? null;
    const mano = combo ? 'ambas' : cI ? 'izquierda' : cD ? 'derecha' : null;

    // 4) Tras un DETENER de seguridad se exige volver a reposo (sin gesto de movimiento) estableMs
    if (bloqueado) {
      if (cand === null) {
        reposoDesde ??= t;
        if (t - reposoDesde >= estableMs) { bloqueado = false; reposoDesde = null; avisarEstado(); }
      } else reposoDesde = null;
      return;
    }

    // 5) Filtro de estabilidad
    if (cand !== candidato.clave) {
      candidato = { clave: cand, desde: t, mano };
      if (cand !== disparado) disparado = null;                // al cambiar de gesto se puede repetir la acción
      avisarEstado(); return;
    }
    if (t - candidato.desde < estableMs) return;
    if (cand === activo) return;                               // sin repetir el mismo comando
    if (cand !== null && cand === disparado) return;           // luz/silencio/demo: una vez por gesto

    // 6) Transición estable
    if (cand === null) { if (activo !== null) detener('reposo estable', { forzar: false, seguridad: false }); return; }
    if (enVuelo > 0) return;                                   // un solo movimiento a la vez
    if (unaVez(cand)) disparado = cand;
    ordenar(cand, mano, 'gesto estable');
  }

  return {
    actualizar, detener, desarmar, fallar, reiniciar, armar, iniciarLocal,
    obtener: () => ({ estado, activo, candidato: candidato.clave, bloqueado, enVuelo }),
  };
}
