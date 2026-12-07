// Entrada 1: JOYSTICK y botones (práctica 4.1). Reutiliza el componente createJoystick de CONTROL.
// Al soltar el joystick se envía DETENER. Solo emite si es la entrada activa (arbitraje).
export function crearFuenteJoystick({ createJoystick, elMov, elBrazo, salida }) {
  let activa = false;
  const ordenar = clave => { if (activa) salida.ordenar(clave, 'joystick'); };
  const opciones = claves => ({ claves, onDirection: c => ordenar(c), onRelease: () => ordenar('detener') });
  // Mismas direcciones que la vista Control: joystick 1 = avance y giro del brazo; joystick 2 = brazo y giro del vehículo.
  createJoystick(elMov, opciones({ arriba: 'adelante', abajo: 'atras', izquierda: 'izquierda', derecha: 'derecha' }));
  createJoystick(elBrazo, opciones({ arriba: 'brazo_arriba', abajo: 'brazo_abajo', izquierda: 'pala_cerrar', derecha: 'pala_abrir' }));

  return {
    nombre: 'joystick',
    activar() { activa = true; },
    desactivar() { activa = false; },
    detener() { /* el DETENER lo manda el árbitro */ },
    cambioModo() {},
  };
}
