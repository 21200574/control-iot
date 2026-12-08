// Cliente del servicio auxiliar de IA (POST /voice/interpret). Sin DOM.
// Envía FormData (el navegador pone el Content-Type multipart; no se fija a mano) con el token de sesión.
export class ErrorIA extends Error {
  // tipo: cuota | timeout | json | red | auth | http
  constructor(mensaje, tipo, status = 0) { super(mensaje); this.tipo = tipo; this.status = status; }
}

export function crearClienteIA({ base, ruta, rutaConfirmar = '/voice/confirm', rutaSalud, timeoutMs, token, fetchFn = (...a) => fetch(...a) }) {
  async function pedir(url, opciones) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try { return await fetchFn(url, { ...opciones, signal: ctrl.signal }); }
    catch (e) { throw e.name === 'AbortError' ? new ErrorIA('La IA tardó demasiado (timeout)', 'timeout') : new ErrorIA('Error de red con el servicio de IA', 'red'); }
    finally { clearTimeout(t); }
  }

  async function interpretar(entrada) { return enviarA(ruta, entrada); }
  // «Sí» / «no» para la propuesta vigente (el servidor solo transcribe y clasifica con reglas fijas).
  async function confirmar(entrada) { return enviarA(rutaConfirmar, entrada); }

  async function enviarA(destino, { audio = null, texto = '', proveedor }) {
    const fd = new FormData();
    fd.append('proveedor', proveedor);
    if (audio) {
      fd.append('duracion_ms', String(audio.duracionMs));
      fd.append('audio', audio.blob, `orden.${audio.mime.includes('mp4') ? 'm4a' : audio.mime.split('/')[1] || 'webm'}`);
    } else fd.append('texto', texto);
    const inicio = performance.now();
    const res = await pedir(base + destino, { method: 'POST', headers: { Authorization: `Bearer ${token()}` }, body: fd });
    const latenciaMs = Math.round(performance.now() - inicio);
    let datos = null;
    try { datos = await res.json(); } catch { throw new ErrorIA('El servicio de IA devolvió un JSON inválido', 'json', res.status); }
    if (!res.ok) {
      const detalle = typeof datos?.detail === 'string' ? datos.detail : `HTTP ${res.status}`;
      if (res.status === 429) throw new ErrorIA(`Cuota o límite agotado: ${detalle}`, 'cuota', 429);
      if (res.status === 504) throw new ErrorIA(detalle, 'timeout', 504);
      if (res.status === 401) throw new ErrorIA(detalle, 'auth', 401);
      if (res.status === 502) throw new ErrorIA(detalle, 'json', 502);
      throw new ErrorIA(detalle, 'http', res.status);
    }
    if (!datos || typeof datos !== 'object' || Array.isArray(datos)) throw new ErrorIA('Respuesta de IA con formato inesperado', 'json', res.status);
    return { propuesta: datos, latenciaMs };
  }

  async function salud() {
    const res = await pedir(base + rutaSalud, { method: 'GET' });
    if (!res.ok) throw new ErrorIA(`HTTP ${res.status}`, 'http', res.status);
    return res.json();
  }

  return { interpretar, confirmar, salud };
}
