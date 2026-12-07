// Cinemática del gemelo: funciones PURAS (sin Three.js, sin DOM, sin red). Probada con node --test.
//
// Estado de la pose (todo lo que el modelo 3D necesita dibujar):
//   x, z      posición del chasis en el suelo (m)
//   rumbo     giro del vehículo alrededor de Y (rad); 0 = mira hacia +X; positivo = izquierda
//   torreta   giro de la plataforma sobre el chasis (°)
//   pluma     ángulo del brazo principal (°); brazo y cucharón siguen a la pluma (acoplados)
//   orugaIzq, orugaDer  distancia recorrida por cada oruga (m), para animar ruedas y eslabones
//
// Los movimientos se INTEGRAN cada fotograma con el tiempo real transcurrido (delta en segundos):
// no hay animaciones fijas por evento. Cada movimiento tiene un plazo (duración autorizada) y se
// detiene al recibir DETENER, al vencer el plazo o al llegar al límite angular.

export function poseInicial(limites) {
  return {
    x: 0, z: 0, rumbo: 0,
    torreta: limites.torreta.inicial,
    pluma: limites.pluma.inicial,
    orugaIzq: 0, orugaDer: 0,
  };
}

// Ángulos de brazo secundario y cucharón a partir de la pluma (acople mecánico de la unidad).
export function angulosAcoplados(pluma, limites) {
  const d = pluma - limites.pluma.inicial;
  return {
    brazo: limites.brazoInicial + d * limites.acoplePluma.brazo,
    cucharon: limites.cucharonInicial + d * limites.acoplePluma.cucharon,
  };
}

const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

export function crearMovimiento({ medidas, limites, velocidades, movimientos, maxSinStopMs, onFin = () => {} }) {
  let pose = poseInicial(limites);
  // canal → { nombre, tipo, signo, hasta (ms), desde (ms) }
  const activos = { a: null, b: null };

  function terminar(canal, motivo) {
    const m = activos[canal];
    if (!m) return;
    activos[canal] = null;
    onFin({ canal, nombre: m.nombre, motivo });
  }

  // nombre: comando del catálogo. duracionMs: plazo autorizado (0/undefined = máximo sin STOP).
  function iniciar(nombre, ahora, duracionMs) {
    const def = movimientos[nombre];
    if (!def) return { ok: false, motivo: `comando sin movimiento en el gemelo: ${nombre}` };
    if (def.tipo === 'detener') { detenerTodo('DETENER'); return { ok: true, detener: true }; }
    const plazo = Math.min(duracionMs > 0 ? duracionMs : maxSinStopMs, maxSinStopMs);
    if (activos[def.canal]) terminar(def.canal, 'reemplazado');
    // Ya en el tope: no arranca (no fuerza el mecanismo).
    if (enLimite(def.tipo, def.signo)) {
      onFin({ canal: def.canal, nombre, motivo: 'límite' });
      return { ok: false, motivo: 'límite' };
    }
    activos[def.canal] = { nombre, tipo: def.tipo, signo: def.signo, desde: ahora, hasta: ahora + plazo };
    return { ok: true, plazo };
  }

  function enLimite(tipo, signo) {
    if (tipo === 'torreta') return signo > 0 ? pose.torreta >= limites.torreta.max : pose.torreta <= limites.torreta.min;
    if (tipo === 'pluma') return signo > 0 ? pose.pluma >= limites.pluma.max : pose.pluma <= limites.pluma.min;
    return false;
  }

  function detenerTodo(motivo) { terminar('a', motivo); terminar('b', motivo); }

  // dt en segundos (ya acotado por quien llama), ahora en ms.
  function actualizar(dt, ahora) {
    // 1) plazos vencidos: se recorta dt para no avanzar más allá del plazo
    const efectivo = {};
    for (const canal of ['a', 'b']) {
      const m = activos[canal];
      if (!m) continue;
      const restante = (m.hasta - (ahora - dt * 1000)) / 1000;
      efectivo[canal] = limitar(Math.min(dt, restante), 0, dt);
    }

    // 2) orugas (cinemática diferencial): v = (vD + vI)/2, ω = (vD − vI)/separación
    let vI = 0, vD = 0, tI = 0;
    for (const canal of ['a', 'b']) {
      const m = activos[canal];
      if (!m) continue;
      const t = efectivo[canal];
      if (m.tipo === 'traslacion') { vI += m.signo * velocidades.oruga * t; vD += m.signo * velocidades.oruga * t; }
      if (m.tipo === 'giroVehiculo') { vI -= m.signo * velocidades.giroOruga * t; vD += m.signo * velocidades.giroOruga * t; }
      tI = Math.max(tI, t);
    }
    if (vI || vD) {
      // vI y vD ya son distancias recorridas en este paso
      const avance = (vD + vI) / 2;
      const giro = (vD - vI) / medidas.separacionOrugas;
      const rumboMedio = pose.rumbo + giro / 2;
      pose.x += avance * Math.cos(rumboMedio);
      pose.z -= avance * Math.sin(rumboMedio);
      pose.rumbo = normalizarRad(pose.rumbo + giro);
      pose.orugaIzq += vI;
      pose.orugaDer += vD;
    }

    // 3) articulaciones con límites
    for (const canal of ['a', 'b']) {
      const m = activos[canal];
      if (!m) continue;
      const t = efectivo[canal];
      if (m.tipo === 'torreta') {
        const nuevo = pose.torreta + m.signo * velocidades.torreta * t;
        pose.torreta = limitar(nuevo, limites.torreta.min, limites.torreta.max);
        if (pose.torreta !== nuevo) { terminar(canal, 'límite'); continue; }
      }
      if (m.tipo === 'pluma') {
        const nuevo = pose.pluma + m.signo * velocidades.pluma * t;
        pose.pluma = limitar(nuevo, limites.pluma.min, limites.pluma.max);
        if (pose.pluma !== nuevo) { terminar(canal, 'límite'); continue; }
      }
      if (ahora >= m.hasta) terminar(canal, 'plazo');
    }
    return pose;
  }

  return {
    iniciar,
    detenerTodo,
    actualizar,
    pose: () => ({ ...pose, ...angulosAcoplados(pose.pluma, limites) }),
    activos: () => ({ a: activos.a && { ...activos.a }, b: activos.b && { ...activos.b } }),
    enMovimiento: () => Boolean(activos.a || activos.b),
    // Reset VISUAL de la pose (no mueve la excavadora física).
    reiniciarPose() { detenerTodo('reinicio visual'); pose = poseInicial(limites); },
  };
}

export function normalizarRad(a) {
  const dos = Math.PI * 2;
  let r = ((a + Math.PI) % dos + dos) % dos - Math.PI;
  if (r === -Math.PI) r = Math.PI;
  return r;
}
