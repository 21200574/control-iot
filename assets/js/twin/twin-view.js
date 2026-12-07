// Visor 3D: escena, cámara, luces, sombras, suelo, OrbitControls y bucle de animación.
// Recibe THREE y OrbitControls por inyección (DIP): el visor no sabe de REST ni de WSS.
//
// Bucle: un solo requestAnimationFrame; delta en segundos acotado (maxDeltaS) tras pausas.
// En cada fotograma: movimiento.actualizar(dt) → modelo.aplicarPose → render → sync.renderizado().

export function crearVisor({ THREE, OrbitControls, contenedor, modelo, movimiento, alDibujar = () => {}, maxDeltaS = 0.1 }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute('aria-label', 'Modelo 3D de la excavadora. Arrastra para girar la cámara, rueda o pellizco para zoom.');
  renderer.domElement.setAttribute('role', 'img');
  contenedor.append(renderer.domElement);

  const escena = new THREE.Scene();
  escena.background = new THREE.Color(0x0d1626);
  escena.fog = new THREE.Fog(0x0d1626, 0.7, 2.2);

  const camara = new THREE.PerspectiveCamera(40, 1, 0.003, 12);
  const CENTRO = 0.035;   // el centro visual de la excavadora queda 3.5 cm delante del centro del chasis (por el brazo)
  const VISTA = { pos: new THREE.Vector3(0.19, 0.11, 0.2), objetivo: new THREE.Vector3(CENTRO, 0.03, 0) };
  camara.position.copy(VISTA.pos);

  const controles = new OrbitControls(camara, renderer.domElement);
  controles.target.copy(VISTA.objetivo);
  controles.enableDamping = true;
  controles.minDistance = 0.06;
  controles.maxDistance = 1.5;
  controles.maxPolarAngle = Math.PI * 0.495;     // no pasa por debajo del suelo
  controles.update();

  // Luces: hemisférica suave + sol con sombras + relleno
  escena.add(new THREE.HemisphereLight(0xdfe9ff, 0x2a2f38, 0.9));
  const sol = new THREE.DirectionalLight(0xffffff, 2.2);
  sol.position.set(0.3, 0.5, 0.22);
  sol.castShadow = true;
  sol.shadow.mapSize.set(2048, 2048);
  Object.assign(sol.shadow.camera, { left: -0.2, right: 0.2, top: 0.2, bottom: -0.2, near: 0.05, far: 1.5 });
  sol.shadow.bias = -0.0002;
  escena.add(sol, sol.target);
  const relleno = new THREE.DirectionalLight(0x9fc4ff, 0.5); relleno.position.set(-0.25, 0.15, -0.3); escena.add(relleno);

  // Suelo con cuadrícula de 1 cm (referencia de escala)
  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshStandardMaterial({ color: 0x1a2436, roughness: 0.95, metalness: 0 }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = true; suelo.name = 'suelo';
  const reja = new THREE.GridHelper(2, 200, 0x3de3ff, 0x2c3b55); reja.position.y = 0.0002;
  reja.material.transparent = true; reja.material.opacity = 0.35;
  escena.add(suelo, reja, modelo.raiz);

  // Tamaño ligado al contenedor
  // En pantallitas angostas/altas se aleja la cámara para que la excavadora completa quepa.
  const distanciaBase = VISTA.pos.distanceTo(VISTA.objetivo);
  const factorAspecto = () => Math.min(2.6, Math.max(1, 1.3 / camara.aspect));
  function encuadrar() {
    const dir = camara.position.clone().sub(controles.target).normalize();
    camara.position.copy(controles.target).addScaledVector(dir, distanciaBase * factorAspecto());
    controles.update();
  }
  function ajustar() {
    const w = Math.max(1, contenedor.clientWidth), h = Math.max(1, contenedor.clientHeight);
    renderer.setSize(w, h, false);
    camara.aspect = w / h; camara.updateProjectionMatrix();
    encuadrar();
  }
  const ro = new ResizeObserver(ajustar); ro.observe(contenedor); ajustar();

  // Seguir al vehículo: el objetivo de la cámara acompaña al chasis (se puede apagar).
  let seguir = true;
  const objetivoChasis = new THREE.Vector3();
  let previo = null, id = null, fps = 0, cuadros = 0, desdeFps = 0;

  function cuadro(t) {
    id = requestAnimationFrame(cuadro);
    const dt = previo === null ? 0 : Math.min((t - previo) / 1000, maxDeltaS);
    previo = t;
    movimiento.actualizar(dt, t);
    const pose = movimiento.pose();
    modelo.aplicarPose(pose);
    sol.position.set(pose.x + 0.3, 0.5, pose.z + 0.22); sol.target.position.set(pose.x, 0, pose.z);
    if (seguir) {
      objetivoChasis.set(pose.x + CENTRO * Math.cos(pose.rumbo), VISTA.objetivo.y, pose.z - CENTRO * Math.sin(pose.rumbo));
      const delta = objetivoChasis.clone().sub(controles.target).multiplyScalar(Math.min(1, dt * 4));
      controles.target.add(delta); camara.position.add(delta);
    }
    controles.update();
    renderer.render(escena, camara);
    cuadros++;
    if (t - desdeFps >= 1000) { fps = Math.round((cuadros * 1000) / (t - desdeFps)); cuadros = 0; desdeFps = t; }
    alDibujar({ fps, pose });
  }

  // Si la pestaña se oculta, rAF se pausa; al volver, previo se reinicia para no dar un salto.
  const alVisibilidad = () => { if (document.hidden) previo = null; };
  document.addEventListener('visibilitychange', alVisibilidad);

  return {
    iniciar() { if (id === null) { previo = null; desdeFps = performance.now(); id = requestAnimationFrame(cuadro); } },
    pausar() { if (id !== null) { cancelAnimationFrame(id); id = null; } },
    restablecerVista() {
      const p = movimiento.pose();
      controles.target.set(p.x + VISTA.objetivo.x, VISTA.objetivo.y, p.z + VISTA.objetivo.z);
      camara.position.set(p.x + VISTA.pos.x, VISTA.pos.y, p.z + VISTA.pos.z);
      encuadrar();
    },
    // Vistas fijas para comparar con las fotografías (Prueba A).
    vista(nombre) {
      const p = movimiento.pose(), d = 0.3, o = new THREE.Vector3(p.x + 0.035 * Math.cos(p.rumbo), 0.035, p.z - 0.035 * Math.sin(p.rumbo));
      const pos = {
        frente: [d, 0.035, 0], atras: [-d, 0.035, 0], izquierda: [0, 0.035, -d], derecha: [0, 0.035, d],
        arriba: [0.0001, d, 0], '45': [d * 0.62, d * 0.42, -d * 0.62],   // frente-izquierda, como la foto del fabricante
      }[nombre];
      if (!pos) return;
      controles.target.copy(o);
      const f = factorAspecto();
      camara.position.set(o.x + pos[0] * f, pos[1] * f, o.z + pos[2] * f);
      controles.update();
    },
    seguir(v) { seguir = Boolean(v); },
    pantallaCompleta() {
      if (document.fullscreenElement) return document.exitFullscreen?.();
      return contenedor.requestFullscreen?.();
    },
    pantallaCompletaDisponible: () => Boolean(contenedor.requestFullscreen),
    captura() { renderer.render(escena, camara); return renderer.domElement.toDataURL('image/png'); },
    fps: () => fps,
    destruir() {
      this.pausar(); ro.disconnect(); document.removeEventListener('visibilitychange', alVisibilidad);
      controles.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
