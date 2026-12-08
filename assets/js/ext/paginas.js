// Páginas Sensorial, Gestos y Voz IA dentro de Control IoT. La navegación (#sensorial, #gestos, #voz)
// la lleva Control IoT; aquí solo se muestra la página pedida y se avisa por el bus para que cada
// una detenga lo suyo al salir (STOP al cambiar de fuente de control).
import { bus, contexto } from './compartido.js?v=20';

export function mostrarPagina(pagina) {          // 'sensorial' | 'gestos' | 'ia' | null (otra vista)
  const anterior = contexto.pagina;
  contexto.pagina = pagina;
  for (const el of document.querySelectorAll('#ext [data-pagina]')) el.hidden = el.dataset.pagina !== pagina;
  if (anterior !== pagina) bus.emit('pagina', pagina, anterior);
}
