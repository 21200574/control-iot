// Cliente REST centralizado: URL base, Fetch con async/await, timeout y errores uniformes.
// Contratos reales (ver docs/CONTRATOS.md): POST /auth/login, GET /vehiculos/{id}/comandos,
// POST /movimiento {id_vehiculo,id_comando}. GET solo consulta; las escrituras van por POST.
import { CONFIG, NOMBRES } from './config.js?v=20';

let token = '';                                  // solo en memoria
export const setToken = t => { token = String(t || '').trim(); };
export const getToken = () => token;
export const hayToken = () => Boolean(token);

export class ApiError extends Error {
  constructor(mensaje, status = 0, detalle = '') { super(mensaje); this.status = status; this.detalle = detalle; }
}

const detalleDe = d => {
  const x = d?.detail;
  if (typeof x === 'string') return x;
  if (Array.isArray(x) && x.length) return x[0]?.msg ?? 'dato no válido';
  return '';
};

async function pedir(ruta, { metodo = 'GET', cuerpo, auth = false, timeout = CONFIG.TIMEOUT_MS, anon = false } = {}) {
  if (typeof ruta !== 'string' || !ruta.startsWith('/')) throw new ApiError('Ruta no válida');
  const headers = {};
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  if (!anon && token) headers.Authorization = `Bearer ${token}`;
  if (auth && !token) throw new ApiError('Inicia sesión para continuar', 401);

  const ctrl = new AbortController();
  const temporizador = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(CONFIG.API_BASE + ruta, {
      method: metodo, headers, signal: ctrl.signal,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
    let datos = null;
    try { datos = await res.json(); } catch { if (res.ok) throw new ApiError('La API devolvió un JSON no válido', res.status); }
    if (!res.ok) {
      const d = detalleDe(datos);
      const amigable = { 401: 'Sesión no válida o expirada', 403: 'Sin permiso para esta operación', 404: 'No encontrado',
        409: 'Operación en conflicto', 422: 'Datos no válidos', 429: 'Demasiados intentos; espera unos minutos', 503: 'Servicio no disponible' };
      throw new ApiError(d || amigable[res.status] || `Error HTTP ${res.status}`, res.status, d);
    }
    return datos;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    // Abortar NO garantiza que el servidor no haya procesado la orden.
    throw new ApiError(e.name === 'AbortError' ? 'Tiempo de espera agotado (la orden pudo llegar al servidor)' : 'Error de red', 0);
  } finally {
    clearTimeout(temporizador);
  }
}

export const ping = ruta => pedir(ruta, { anon: true, timeout: 5000 });
export const login = (correo, password) => pedir('/auth/login', { metodo: 'POST', cuerpo: { correo, password }, anon: true });
export const entrarInvitado = () => pedir('/invitado/entrar', { metodo: 'POST', anon: true });
export const cerrarSesion = () => pedir('/auth/logout', { metodo: 'POST', auth: true });
export const getComandos = id => pedir(`/vehiculos/${Number(id)}/comandos`);

const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/_/g, ' ').trim().toLowerCase();

// Valida el catálogo y mapea clave de acción -> id_comando real. Rechaza datos inválidos.
export function mapearCatalogo(lista) {
  if (!Array.isArray(lista)) throw new ApiError('El catálogo no tiene el formato esperado');
  const activos = lista.filter(c => c && Number.isInteger(c.id_comando) && typeof c.nombre === 'string' && c.activo !== 0 && c.activo !== false);
  const ids = {}, faltan = [];
  for (const [clave, alias] of Object.entries(NOMBRES)) {
    const c = activos.find(x => alias.includes(norm(x.nombre)));
    if (c) ids[clave] = { id_comando: c.id_comando, nombre: c.nombre, codigo: c.codigo };
    else faltan.push(clave);
  }
  return { ids, faltan };
}

export const getDemos = id => pedir(`/vehiculos/${Number(id)}/demos`);
export const ejecutarDemo = idDemo => pedir(`/demos/${Number(idDemo)}/ejecutar`, { metodo: 'POST', auth: true });
export const cancelarDemo = id => pedir(`/vehiculos/${Number(id)}/demos/cancelar`, { metodo: 'POST', auth: true });

// Adaptador de envío: claves de acción -> contratos reales.
//   * movimientos y DETENER: POST /movimiento {id_vehiculo, id_comando}
//   * luz / silencio: alternan entre su comando de encender y de apagar según el último estado aceptado
//   * demo: POST /demos/{id}/ejecutar con la primera DEMO de la unidad (no pasa por /movimiento)
// DETENER con una DEMO en ejecución (409): cancela la DEMO y vuelve a enviar DETENER.
export function crearEnvio(catalogo, { inicial = { luz: true, silencio: false }, onEstado = () => {} } = {}) {
  const estado = { ...inicial };

  const movimiento = (clave, timeout) => {
    const c = catalogo.ids[clave];
    if (!c) throw new ApiError(`«${clave}» no existe en el catálogo`);
    return pedir('/movimiento', {                      // escritura: POST con JSON, nunca GET
      metodo: 'POST', auth: true, timeout: timeout ?? CONFIG.CONTROL.maxEsperaHttpMs,
      cuerpo: { id_vehiculo: CONFIG.VEHICLE_ID, id_comando: c.id_comando },
    });
  };

  return async function enviarComando(clave, { timeout } = {}) {
    if (clave === 'luz' || clave === 'silencio') {
      const encendido = estado[clave];
      const real = clave === 'luz' ? (encendido ? 'luz_off' : 'luz_on') : (encendido ? 'silencio_off' : 'silencio_on');
      const r = await movimiento(real, timeout);
      estado[clave] = !encendido;
      onEstado({ ...estado }, real);
      return r;
    }
    if (clave === 'demo') {
      const demos = await getDemos(CONFIG.VEHICLE_ID);
      const demo = Array.isArray(demos) ? demos.find(d => Number.isInteger(d?.id_demo)) : null;
      if (!demo) throw new ApiError('La unidad no tiene ninguna DEMO disponible');
      const r = await ejecutarDemo(demo.id_demo);
      onEstado({ ...estado }, `demo ${demo.nombre ?? demo.id_demo}`);
      return r;
    }
    try { return await movimiento(clave, timeout); }
    catch (e) {
      if (clave === 'detener' && e.status === 409) {   // hay una DEMO en ejecución: cancelarla
        try { await cancelarDemo(CONFIG.VEHICLE_ID); } catch (x) { if (x.status !== 404) throw x; }
        return movimiento(clave, timeout);
      }
      throw e;
    }
  };
}
