// Fechas: los eventos WebSocket traen zona explícita (UTC); las filas de MySQL llegan sin zona.
// Por defecto se interpretan como UTC (RDS usa UTC si no se configuró otra zona); ver DB_FECHAS_EN_UTC.
const CON_ZONA = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export function parseMarca(valor, naiveEsUTC = true) {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  let s = valor.trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1');
  if (!CON_ZONA.test(s) && naiveEsUTC) s += 'Z';
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

const FECHA = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' });
const HORA = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export const fecha = t => (t == null ? '—' : FECHA.format(t));
export const hora = t => (t == null ? '—' : HORA.format(t));

// Nombre que se MUESTRA de cada comando. La base de datos y el ESP32 siguen usando los nombres
// originales (AVANZAR, CERRAR_PALA...) como identificador: aquí solo cambia la etiqueta.
// Joystick 1: Adelante, Retroceder, Girar brazo izquierda/derecha.
// Joystick 2: Subir/Bajar brazo, Girar izquierda/derecha.
const NOMBRE_VISIBLE = {
  'avanzar': 'Adelante', 'retroceder': 'Retroceder',
  'girar izquierda': 'Girar brazo izquierda', 'girar derecha': 'Girar brazo derecha',
  'subir brazo': 'Subir brazo', 'bajar brazo': 'Bajar brazo',
  'cerrar pala': 'Girar izquierda', 'abrir pala': 'Girar derecha',
  'luz encender': 'Encender luz', 'luz apagar': 'Apagar luz',
  'silencio activar': 'Activar silencio', 'silencio desactivar': 'Desactivar silencio',
  'detener': 'DETENER', 'demo': 'DEMO',
};
const normNombre = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/_/g, ' ').trim().toLowerCase();
export const nombreComando = s => NOMBRE_VISIBLE[normNombre(s)] ?? String(s ?? '').replace(/_/g, ' ');
