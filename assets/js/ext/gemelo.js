// Gemelo digital 3D (práctica 5.4) compartido por las vistas Sensorial, Gestos y Voz IA de Control IoT.
// Modo local (simulación): el modelo repite cada comando simulado. Envío real: el modelo se mueve
// solo con los eventos WSS válidos de la unidad (pose estimada, sin sensores en la excavadora).
import { bus } from './compartido.js?v=20';

// Clave de la app → nombre del comando en la base de datos.
const NOMBRE = {
  adelante: 'AVANZAR', atras: 'RETROCEDER', izquierda: 'GIRAR_IZQUIERDA', derecha: 'GIRAR_DERECHA',
  cabina_izquierda: 'CERRAR_PALA', cabina_derecha: 'ABRIR_PALA', pala_subir: 'SUBIR_BRAZO', pala_bajar: 'BAJAR_BRAZO',
  detener: 'DETENER',
};
let g = null;

export const gemelo = {
  // Comando simulado (modo local) de cualquier página.
  local(clave, origen) {
    if (!g) return;
    if (clave === 'luz_on' || clave === 'luz_off') return g.luz(clave === 'luz_on');
    const n = NOMBRE[clave];
    if (n) g.local(n, origen, 0);
  },
  // true = envío real habilitado (el modelo sigue los eventos WSS); false = simulación.
  real(activo) {
    if (!g) return;
    const e = g.estado();
    if (activo && !(e.modo === 'REAL' && e.armado)) g.armarReal();
    if (!activo && e.modo === 'REAL') g.usarDemo();
  },
  falla(motivo) { if (g && g.estado().modo === 'REAL') g.falla(motivo); },
};

// Dentro de Control IoT el gemelo es el mismo de las vistas Control y Monitoreo: Control IoT ya le
// pasa los eventos WSS (twin-app.js), así que aquí no se vuelven a pasar.
bus.on('ws-estado', e => { if (e !== 'en_linea') gemelo.falla('WSS no disponible'); });
bus.on('pagina', () => g?.usarDemo('cambio de página'));
bus.on('sesion', u => { if (!u) g?.usarDemo('sesión cerrada'); });

// Control IoT entrega su instancia del gemelo (una sola escena WebGL para todas las vistas).
export function usar(instancia) { g = instancia; }
