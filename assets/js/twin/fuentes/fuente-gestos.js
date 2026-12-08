// Entrada 2: GESTOS por visión por computadora (práctica 5.1). Misma lógica: MediaPipe Hand Landmarker,
// conteo de dedos por mano y el controlador con estabilidad, pérdida de mano = DETENER y rearme manual.
// La cámara solo se abre aquí y se cierra al cambiar de entrada; el video no se graba ni se transmite.
import { CONFIG_GESTOS } from '../../entradas/gestos/config-gestos.js?v=20';
import { crearCamara, compatible } from '../../entradas/gestos/camera.js?v=20';
import { crearRastreador } from '../../entradas/gestos/hand-tracker.js?v=20';
import { clasificarMano } from '../../entradas/gestos/gesture-engine.js?v=20';
import { crearControlador, ESTADOS } from '../../entradas/gestos/command-controller.js?v=20';

const TEXTO = { uno: '☝ 1 dedo', dos: '✌ 2 dedos', tres: '3 dedos', abierta: '✋ mano abierta', puno: '✊ puño (reposo)', ambiguo: '¿?' };

export function crearFuenteGestos({ els, salida }) {
  const cfg = structuredClone(CONFIG_GESTOS);
  const camara = crearCamara(els.video);
  let rastreador = null, corriendo = false, raf = null, activa = false;
  const previo = { izquierda: null, derecha: null };

  const controlador = crearControlador({
    config: cfg,
    enviar: clave => salida.enviar(clave),
    onEstado: ({ estado, activo }) => {
      els.estado.textContent = `${estado}${activo ? ` · ${activo}` : ''}`;
      els.estado.dataset.estado = estado;
      els.rearme.hidden = estado !== ESTADOS.ERROR;
    },
    onComando: c => {
      if (c.tipo === 'simulado') salida.simular(c.clave, 'gestos');
      if (c.tipo === 'error') salida.aviso(`Gestos: error HTTP (${c.clave}): ${c.error}`, 'mal');
      if (c.tipo === 'solicitado') salida.registro(`Gestos → ${c.clave}${c.motivo ? ` · ${c.motivo}` : ''}`);
    },
    onAviso: m => salida.aviso(`Gestos: ${m}`, 'aviso'),
  });

  const manoDe = etiqueta => {
    const esLeft = String(etiqueta).toLowerCase() === 'left';
    return (cfg.INVERTIR_LATERALIDAD ? !esLeft : esLeft) ? 'izquierda' : 'derecha';
  };
  const aspecto = () => (els.video.videoHeight ? els.video.videoWidth / els.video.videoHeight : 4 / 3);

  function armarSegunModo() {
    if (!corriendo || !activa) return;
    if (salida.real()) controlador.armar(); else controlador.iniciarLocal();
  }

  async function iniciar() {
    const problema = compatible();
    if (problema) { els.mensaje.textContent = problema; return; }
    els.iniciar.disabled = true;
    els.mensaje.textContent = 'Cargando el modelo de manos y la cámara…';
    try {
      rastreador = await crearRastreador(cfg.MEDIAPIPE);
      await camara.iniciar();
      els.video.classList.toggle('espejo', cfg.ESPEJO);
      els.mensaje.textContent = 'Mano IZQUIERDA: 1 avanzar · 2 retroceder · 3 girar brazo izq. · abierta girar brazo der. — Mano DERECHA: 1 subir brazo · 2 bajar brazo · 3 girar izq. · abierta girar der. — Ambos puños: DETENER.';
      els.cerrar.disabled = false;
      corriendo = true;
      armarSegunModo();
      raf = requestAnimationFrame(bucle);
      salida.registro('Gestos: cámara activa.');
    } catch (e) {
      rastreador?.cerrar(); rastreador = null; camara.detener();
      els.mensaje.textContent = e.message;
      els.iniciar.disabled = false;
    }
  }

  function cerrar(motivo = 'cámara cerrada') {
    corriendo = false; cancelAnimationFrame(raf);
    controlador.desarmar(motivo);
    camara.detener();
    rastreador?.cerrar(); rastreador = null;
    previo.izquierda = previo.derecha = null;
    els.izq.textContent = '—'; els.der.textContent = '—';
    els.iniciar.disabled = false; els.cerrar.disabled = true;
    els.mensaje.textContent = 'Cámara cerrada. Pulsa «Iniciar cámara».';
  }

  function bucle() {
    if (!corriendo) return;
    raf = requestAnimationFrame(bucle);
    const t = performance.now();
    let manos;
    try { manos = rastreador.detectar(els.video, t); }
    catch (e) { salida.aviso(`Gestos: error de detección: ${e.message}`, 'mal'); controlador.fallar('error de detección'); return; }
    if (manos === null) return;
    const asig = { izquierda: [], derecha: [] };
    for (const m of manos) asig[manoDe(m.etiqueta)].push(m);
    const r = { izquierda: null, derecha: null };
    for (const lado of ['izquierda', 'derecha']) {
      const lista = asig[lado];
      if (!lista.length) { previo[lado] = null; continue; }
      if (lista.length > 1) { r[lado] = { mano: lado, gesto: 'ambiguo', ambiguo: true, motivo: 'lateralidad duplicada' }; continue; }
      r[lado] = clasificarMano(lista[0].landmarks, lado, cfg.GESTOS, null, previo[lado], aspecto());
      previo[lado] = r[lado].gesto;
    }
    els.izq.textContent = r.izquierda ? TEXTO[r.izquierda.gesto] ?? r.izquierda.gesto : '—';
    els.der.textContent = r.derecha ? TEXTO[r.derecha.gesto] ?? r.derecha.gesto : '—';
    controlador.actualizar({ t, izquierda: r.izquierda, derecha: r.derecha });
  }

  els.iniciar.addEventListener('click', iniciar);
  els.cerrar.addEventListener('click', () => cerrar());
  els.rearme.addEventListener('click', () => { controlador.reiniciar(); armarSegunModo(); salida.registro('Gestos: rearmado manual.'); });

  return {
    nombre: 'gestos',
    activar() { activa = true; armarSegunModo(); },
    desactivar() { activa = false; if (corriendo) cerrar('cambio de entrada'); else controlador.desarmar('cambio de entrada'); },
    detener(motivo = 'botón DETENER') { controlador.detener(motivo); },
    fallar(motivo) { controlador.fallar(motivo); },
    cambioModo() { if (!corriendo) return; controlador.desarmar('cambio de modo DEMO/REAL'); armarSegunModo(); },
  };
}
