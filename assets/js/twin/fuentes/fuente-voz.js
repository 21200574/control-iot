// Entrada 4: VOZ con IA (práctica 5.3). Asistente con nombre («Titán»): oye el nombre, toma la orden
// hasta 2 s de silencio, la IA (Gemini/Groq en el servicio auxiliar del EC2) propone un comando JSON,
// se valida otra vez contra el catálogo real y SE CONFIRMA por voz («¿Avanzar? Di sí o no»).
// «Alto» / «detente» detiene sin IA y sin decir el nombre.
import { CONFIG_VOZ } from '../../entradas/voz/config-voz.js?v=20';
import { crearDespertador, crearReconocedorNavegador, reconocimientoDisponible, buscarNombre, esParada, normalizarTexto, ESTADOS_DESP } from '../../entradas/voz/despertador.js?v=20';
import { crearClienteIA } from '../../entradas/voz/ai-client.js?v=20';
import { crearControladorVoz, ESTADOS_VOZ, normalizarCodigo } from '../../entradas/voz/voice-controller.js?v=20';

const ACCION = {
  AVANZAR: 'Avanzar', RETROCEDER: 'Retroceder', GIRAR_IZQUIERDA: 'Girar brazo izquierda', GIRAR_DERECHA: 'Girar brazo derecha',
  SUBIR_BRAZO: 'Subir brazo', BAJAR_BRAZO: 'Bajar brazo', CERRAR_PALA: 'Girar izquierda', ABRIR_PALA: 'Girar derecha',
  LUZ_ENCENDER: 'Encender la luz', LUZ_APAGAR: 'Apagar la luz', SILENCIO_ACTIVAR: 'Silenciar', SILENCIO_DESACTIVAR: 'Activar el sonido', DETENER: 'Detener',
};
const leer = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };

export function crearFuenteVoz({ els, salida, catalogo }) {
  const IA = CONFIG_VOZ;
  let activa = false, escuchando = false, hablando = false;
  const nombre = () => { const n = leer('voz.nombre', IA.NOMBRE).trim(); return normalizarTexto(n).replace(/\s/g, '').length >= 4 ? n : IA.NOMBRE; };
  const burbuja = t => { els.burbuja.textContent = t; };
  const espera = () => `Di «${nombre()}» y tu orden. Ej.: «${nombre()}, avanza un poco».`;

  const cliente = crearClienteIA({ base: IA.BASE, ruta: IA.RUTA, rutaConfirmar: IA.RUTA_CONFIRMAR, rutaSalud: IA.SALUD, timeoutMs: IA.TIMEOUT_MS, token: () => catalogo.token() });

  const controlador = crearControladorVoz({
    config: { permitidos: catalogo.permitidos, durMin: IA.DUR_MIN, durMax: IA.DUR_MAX, vigenciaMs: IA.VIGENCIA_MS },
    enviar: clave => salida.enviar(clave),
    claveDe: codigo => catalogo.claveDeCodigo(codigo),
    onEstado: ({ estado }) => { els.estado.textContent = estado; els.estado.dataset.estado = estado; els.rearme.hidden = estado !== ESTADOS_VOZ.ERROR; },
    onEvento: ev => {
      if (ev.tipo === 'simulado') salida.simular(ev.clave, 'voz');
      if (ev.tipo === 'solicitado') salida.registro(`Voz → ${ev.clave}${ev.motivo ? ` · ${ev.motivo}` : ''}`);
      if (ev.tipo === 'error') salida.aviso(`Voz: error HTTP (${ev.clave}): ${ev.error}`, 'mal');
      if (ev.tipo === 'rechazo') salida.aviso(`Voz: no se ejecutó: ${ev.motivo}`, 'aviso');
      if (ev.tipo === 'falla') salida.aviso(`Voz: ${ev.motivo}. Rearma manualmente.`, 'mal');
    },
  });

  // ---------------------------------------------------------------- respuestas habladas
  function decir(texto, despues = () => {}) {
    burbuja(texto);
    if (!els.hablar.checked || !('speechSynthesis' in window)) { setTimeout(despues, 150); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'es-MX'; u.rate = 1.08;
    const voz = speechSynthesis.getVoices().find(v => v.lang?.startsWith('es'));
    if (voz) u.voice = voz;
    hablando = true; reconocedor?.pausar();
    let listo = false;
    const fin = () => { if (listo) return; listo = true; hablando = false; if (escuchando) reconocedor?.reanudar(); setTimeout(despues, 200); };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, Math.min(9000, 1800 + texto.length * 90));
    speechSynthesis.speak(u);
  }
  const volver = () => { if (escuchando) { desp.dormir(); burbuja(espera()); } };

  async function interpretar(texto) {
    if (!catalogo.listo()) { decir('Primero inicia sesión y carga el catálogo.', volver); return; }
    if (controlador.obtener().estado === ESTADOS_VOZ.ERROR) { decir('Estoy en error. Pulsa Rearmar.', volver); return; }
    const g = controlador.interpretando();
    if (!g) { volver(); return; }
    burbuja('Pensando…');
    try {
      const { propuesta, latenciaMs } = await cliente.interpretar({ texto, proveedor: els.proveedor.value });
      els.latencia.textContent = `${latenciaMs} ms`;
      const p = controlador.recibir(propuesta, g);
      if (!p) { decir('No entendí la orden. Repítela, por favor.', volver); return; }
      if (p.codigo === 'DETENER' || !els.confirmar.checked) { await confirmar(); return; }
      decir(`¿${ACCION[p.codigo] ?? p.codigo}? Di sí o no.`, () => {
        if (controlador.obtener().estado !== ESTADOS_VOZ.PROPUESTA) return volver();
        desp.esperarRespuesta(); burbuja('¿Sí o no?');
      });
    } catch (e) {
      els.latencia.textContent = '—';
      if (e.tipo === 'cuota' || e.tipo === 'auth') { controlador.fallar(e.message); decir('No pude consultar a la inteligencia artificial. Pulsa Rearmar.', volver); }
      else { controlador.cancelar(e.message); decir('No pude consultar a la inteligencia artificial. Repite la orden.', volver); }
    }
  }

  async function confirmar() {
    const p = controlador.obtener().propuesta;
    const ok = await controlador.confirmar({ enviarReal: salida.real() });
    decir(ok && p ? `${ACCION[p.codigo] ?? p.codigo}${salida.real() ? '' : ', en el modelo'}.` : 'No se ejecutó.', volver);
  }

  async function responder(r, texto) {
    if (controlador.obtener().estado !== ESTADOS_VOZ.PROPUESTA) return volver();
    if (r === 'si') return confirmar();
    if (r === 'no') { controlador.cancelar('dijiste «no»'); return decir('Cancelado.', volver); }
    controlador.cancelar('nueva orden');
    if (texto) return interpretar(buscarNombre(texto, [nombre()]) ?? texto);
    decir('No oí respuesta. Cancelado.', volver);
  }

  function detenerYa(motivo) {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    if (hablando) { hablando = false; if (escuchando) reconocedor?.reanudar(); }
    controlador.detener(motivo, { enviarReal: salida.real() });
  }

  // ---------------------------------------------------------------- palabra de activación
  const desp = crearDespertador({
    nombres: () => [nombre()],
    finOrdenMs: IA.FIN_ORDEN_MS, esperaOrdenMs: IA.ESPERA_ORDEN_MS, esperaRespuestaMs: IA.ESPERA_RESPUESTA_MS,
    onEstado: e => { els.orbe.dataset.escucha = e; els.orbeTxt.textContent = e === ESTADOS_DESP.ATENTO ? 'Te escucho…' : e === ESTADOS_DESP.RESPUESTA ? '¿Sí o no?' : e === ESTADOS_DESP.OCUPADO ? 'Pensando…' : e === ESTADOS_DESP.DORMIDO ? `Di «${nombre()}»` : 'Activar'; },
    onNombre: resto => burbuja(resto ? `«${resto}»` : 'Te escucho…'),
    onParcial: t => { if (t) burbuja(`«${t}»`); },
    onOrden: texto => { salida.registro(`Voz: «${texto}»`); interpretar(texto); },
    onSinOrden: () => volver(),
    onParada: t => { salida.registro(`Voz: parada «${t}»`); detenerYa('«alto» por voz'); decir('Detenido.', volver); },
    onRespuesta: (c, t) => responder(c, t),
  });
  const reconocedor = reconocimientoDisponible() ? crearReconocedorNavegador({
    idioma: 'es-MX',
    onResultados: l => desp.alimentar(l),
    onSesion: () => desp.nuevaSesion(),
    onError: (tipo) => { if (tipo === 'permiso') { apagar(); burbuja('Permite el micrófono y pulsa el botón redondo.'); } },
  }) : null;

  function encender() {
    if (!reconocedor) { burbuja('Este navegador no tiene reconocimiento de voz: usa Chrome o Edge, o la caja de texto.'); return; }
    escuchando = true; desp.encender(); reconocedor.iniciar(); burbuja(espera());
    els.orbe.setAttribute('aria-pressed', 'true');
  }
  function apagar() {
    escuchando = false; reconocedor?.detener(); desp.apagar();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    els.orbe.setAttribute('aria-pressed', 'false'); els.orbeTxt.textContent = 'Activar';
  }

  els.orbe.addEventListener('click', () => { if (!activa) return; if (escuchando) apagar(); else encender(); });
  els.texto.addEventListener('submit', e => {
    e.preventDefault();
    const t = els.textoIn.value.trim(); if (!t || !activa) return;
    if (esParada(t)) { detenerYa('«alto» escrito'); return; }
    interpretar(buscarNombre(t, [nombre()]) ?? t);
  });
  els.rearme.addEventListener('click', () => { controlador.reiniciar(); salida.registro('Voz: rearmado manual.'); volver(); });
  for (const p of IA.PROVEEDORES) { const o = document.createElement('option'); o.value = p.id; o.textContent = p.nombre; els.proveedor.append(o); }
  els.proveedor.value = leer('voz.proveedor', 'gemini');
  controlador.reiniciar();

  return {
    nombre: 'voz',
    activar() { activa = true; encender(); },
    desactivar() { activa = false; apagar(); controlador.cancelar('cambio de entrada'); },
    detener(motivo = 'botón DETENER') { detenerYa(motivo); },
    fallar(motivo) { controlador.fallar(motivo); },
    cambioModo() { controlador.cancelar('cambio de modo DEMO/REAL'); },
    normalizarCodigo,
  };
}
