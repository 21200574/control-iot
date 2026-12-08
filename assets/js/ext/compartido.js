// Estado compartido entre las páginas (Sensorial e IA): sesión, catálogo, envío REST y WSS.
// La página sensorial (app.js) es dueña de la sesión y del WebSocket; la página de voz los reutiliza
// sin duplicar contratos ni abrir otro WebSocket.
const oyentes = new Map();

export const bus = {
  on(evento, fn) { if (!oyentes.has(evento)) oyentes.set(evento, []); oyentes.get(evento).push(fn); },
  emit(evento, ...args) {
    for (const fn of oyentes.get(evento) ?? []) { try { fn(...args); } catch (e) { console.error(e); } }
  },
};

export const contexto = {
  token: () => '',          // función que devuelve el token actual (solo en memoria)
  catalogo: null,           // { ids: { clave: { id_comando, nombre } }, faltan: [] }
  enviar: null,             // adaptador de envío (POST /movimiento y demos)
  wsEstado: 'desconectado',
  apiOk: false,
  pagina: null,             // página visible: 'sensorial' | 'gestos' | 'ia' | null (otra vista de Control IoT)
};
