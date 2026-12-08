// Entrada 3: GIROSCOPIO y acelerómetro del teléfono (práctica 5.2). Misma lógica: calibración neutral,
// inclinación/rotación relativas con histéresis, sacudida = pulso de 1 s del brazo, y habilitación
// MANTENIDA (solo se mueve mientras se mantiene presionado el botón). Las lecturas no salen del teléfono.
import { CONFIG_GIRO } from '../../entradas/giro/config-giro.js?v=20';
import { crearSensores, disponibilidad } from '../../entradas/giro/sensor-manager.js?v=20';
import { calibrar, relativa, filtrar, clasificar, muestraValida, pantallaValida } from '../../entradas/giro/orientation-engine.js?v=20';
import { paso, ESTADO_INICIAL, aceleracionLineal, proyectarVertical, validarGravedad } from '../../entradas/giro/shake-engine.js?v=20';
import { crearControlador, ESTADOS } from '../../entradas/giro/command-controller.js?v=20';

const TEXTO = {
  adelante: 'Inclinado al frente → AVANZAR', atras: 'Inclinado atrás → RETROCEDER',
  izquierda: 'Inclinado a la izquierda → GIRAR BRAZO IZQ.', derecha: 'Inclinado a la derecha → GIRAR BRAZO DER.',
  cabina_izquierda: 'Rotado a la izquierda → GIRAR IZQUIERDA', cabina_derecha: 'Rotado a la derecha → GIRAR DERECHA',
  pala_subir: 'Sacudida arriba → SUBIR BRAZO', pala_bajar: 'Sacudida abajo → BAJAR BRAZO',
};

export function crearFuenteGiro({ els, salida }) {
  const cfg = structuredClone(CONFIG_GIRO);
  let activa = false, sensoresOk = false, neutral = null, calibrando = null;
  let sacudidaOk = { fiable: false, signo: 1 };
  let filtrada = null, previo = null, estadoSac = { ...ESTADO_INICIAL }, ultimoMovT = -1, ultima = null, candidatoActual = 'invalido';

  const controlador = crearControlador({
    config: cfg,
    enviar: clave => salida.enviar(clave),
    onEstado: s => {
      els.estado.textContent = `${s.estado}${s.activo ? ` · ${s.activo}` : ''}${s.requiereNeutral && [ESTADOS.LOCAL, ESTADOS.ARMADO].includes(s.estado) ? ' · vuelve a neutral' : ''}`;
      els.estado.dataset.estado = s.estado;
      els.rearme.hidden = s.estado !== ESTADOS.ERROR;
      if (s.estado === ESTADOS.DESARMADO || s.estado === ESTADOS.ERROR) els.mantener.dataset.presionado = 'false';
    },
    onComando: c => {
      if (c.tipo === 'simulado') salida.simular(c.clave, 'giroscopio');
      if (c.tipo === 'error') salida.aviso(`Giroscopio: error HTTP (${c.clave}): ${c.error}`, 'mal');
      if (c.tipo === 'solicitado') salida.registro(`Giroscopio → ${c.clave}${c.motivo ? ` · ${c.motivo}` : ''}`);
    },
    onAviso: m => salida.aviso(`Giroscopio: ${m}`, 'aviso'),
  });

  function procesar(m) {
    ultima = m;
    const t = m.t, o = m.orientacion, mv = m.movimiento;
    const valido = Boolean(o && t - o.t <= cfg.SENSORES.maxEdadMs && muestraValida(o) && pantallaValida(m.pantalla));
    if (calibrando && valido) calibrando.push({ ...o, acelG: mv?.acelG ?? null, acel: mv?.acel ?? null });
    let candidato = 'invalido';
    if (valido && neutral) {
      filtrada = filtrar(filtrada, relativa(o, neutral), cfg.SENSORES.filtro);
      candidato = clasificar(filtrada, cfg.ORIENTACION, previo).candidato;
      if (candidato !== 'conflicto') previo = candidato;
    } else if (!valido) { filtrada = null; previo = null; }
    candidatoActual = candidato;
    let s = { evento: null, enCurso: false };
    if (valido && mv && t - mv.t <= cfg.SENSORES.maxEdadMs) {
      const lin = aceleracionLineal({ ...mv, beta: o.beta, gamma: o.gamma }, sacudidaOk.signo);
      const vert = lin ? proyectarVertical(lin, o.beta, o.gamma) : null;
      if (sacudidaOk.fiable && vert !== null && mv.t !== ultimoMovT) {
        ultimoMovT = mv.t;
        const r = paso(estadoSac, { t: mv.t, vertical: vert }, cfg.SACUDIDA);
        estadoSac = r.estado; s = { evento: r.evento, enCurso: r.enCurso };
      } else s = { evento: null, enCurso: estadoSac.fase !== 'reposo' };
    }
    controlador.actualizar({ t, valido: valido && Boolean(neutral), orientacion: candidato, sacudida: s });
    els.lectura.textContent = !pantallaValida(m.pantalla) ? 'Gira el teléfono a vertical'
      : !valido ? 'Sin datos válidos' : !neutral ? 'Calibra la posición neutral'
      : candidato === 'conflicto' ? 'Conflicto: dos movimientos a la vez' : candidato === null ? 'Neutral' : TEXTO[candidato] ?? candidato;
  }

  // Si dejan de llegar muestras se procesan como inválidas (el controlador desarma).
  setInterval(() => {
    if (!sensoresOk) return;
    const t = performance.now();
    if (!ultima || t - (ultima.orientacion?.t ?? 0) > cfg.SENSORES.maxEdadMs) procesar({ orientacion: ultima?.orientacion ?? null, movimiento: null, pantalla: ultima?.pantalla ?? 0, t });
  }, 100);

  const sensores = crearSensores({
    onMuestra: m => { if (activa) procesar(m); },
    onEstado: e => { els.mensaje.textContent = e === 'activo' ? 'Sensores activos. Sostén el teléfono en vertical y pulsa «Calibrar».' : e === 'esperando' ? 'Esperando lecturas…' : 'Sensores inactivos.'; },
  });

  els.activar.addEventListener('click', async () => {
    const problema = disponibilidad();
    if (problema) { els.mensaje.textContent = problema; return; }
    try { await sensores.activar(); sensoresOk = true; els.calibrar.disabled = false; els.activar.disabled = true; }
    catch (e) { els.mensaje.textContent = e.message; }
  });

  els.calibrar.addEventListener('click', () => {
    controlador.desarmar('calibración');
    calibrando = [];
    els.calibrar.disabled = true; els.mensaje.textContent = 'Calibrando: mantén el teléfono quieto…';
    setTimeout(() => {
      const lista = (calibrando ?? []).slice(-cfg.SENSORES.muestrasCalibracion); calibrando = null;
      els.calibrar.disabled = false;
      const c = calibrar(lista, cfg.SENSORES.maxRuidoCalibracion);
      if (!c) { els.mensaje.textContent = 'No se pudo calibrar: el teléfono se movió. Repite quieto.'; return; }
      neutral = c; filtrada = null; previo = null; estadoSac = { ...ESTADO_INICIAL };
      const conAcel = lista.filter(x => x.acel && Number.isFinite(x.acel.x)).length;
      sacudidaOk = conAcel >= lista.length / 2 ? { fiable: true, signo: 1 } : validarGravedad(lista, cfg.SACUDIDA.maxErrorGravedad);
      els.mensaje.textContent = `Calibrado. Mantén presionado «Mover» e inclina o rota el teléfono${sacudidaOk.fiable ? '; sacude arriba/abajo para el brazo' : ' (sacudidas no disponibles en este equipo)'}.`;
    }, 1200);
  });

  // Habilitación mantenida
  function presionar() {
    if (!activa) return;
    if (controlador.obtener().estado === ESTADOS.ERROR) return salida.aviso('Giroscopio: rearma primero.', 'aviso');
    const falta = !sensoresOk ? 'activa los sensores' : !neutral ? 'calibra la posición neutral' : candidatoActual !== null ? 'vuelve a la posición neutral' : '';
    if (falta) return salida.aviso(`Giroscopio: ${falta}.`, 'aviso');
    els.mantener.dataset.presionado = 'true';
    if (salida.real()) controlador.armar(); else controlador.iniciarLocal();
  }
  function soltar() {
    if (![ESTADOS.LOCAL, ESTADOS.ARMADO, ESTADOS.ENVIANDO].includes(controlador.obtener().estado)) return;
    els.mantener.dataset.presionado = 'false';
    controlador.desarmar('habilitación suelta');
  }
  els.mantener.addEventListener('pointerdown', e => { e.preventDefault(); els.mantener.setPointerCapture?.(e.pointerId); presionar(); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) els.mantener.addEventListener(ev, soltar);
  els.mantener.addEventListener('contextmenu', e => e.preventDefault());
  els.mantener.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); presionar(); } });
  els.mantener.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') soltar(); });
  els.rearme.addEventListener('click', () => { controlador.reiniciar(); salida.registro('Giroscopio: rearmado manual.'); });
  window.addEventListener('orientationchange', () => controlador.desarmar('cambio de orientación de pantalla'));

  return {
    nombre: 'giroscopio',
    activar() { activa = true; },
    desactivar() { activa = false; controlador.desarmar('cambio de entrada'); if (sensoresOk) { sensores.desactivar(); sensoresOk = false; els.activar.disabled = false; els.calibrar.disabled = true; } },
    detener(motivo = 'botón DETENER') { controlador.detener(motivo); },
    fallar(motivo) { controlador.fallar(motivo); },
    cambioModo() { controlador.desarmar('cambio de modo DEMO/REAL'); },
  };
}
