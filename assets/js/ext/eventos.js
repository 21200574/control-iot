// Resumen de un evento WSS de Control IoT para mostrarlo en Sensorial, Gestos y Voz IA.
// El WebSocket lo abre Control IoT (websocket.js); aquí solo se lee el evento.
export function resumirEvento(m) {
  return {
    tipo: m.tipo,
    id_vehiculo: m.id_vehiculo ?? null,
    id_comando: m.id_comando ?? null,
    fecha_hora: m.fecha_hora ?? null,
  };
}
