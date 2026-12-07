// Modelo 3D articulado de la excavadora, construido con grupos de Three.js (sin archivo GLB).
// Réplica del modelo comercial «970» 1:64 de aleación de la unidad del proyecto:
//   orugas gris oscuro con tacos y 5 rodillos, chasis gris, plataforma amarilla, cabina blanca con
//   vidrios oscuros a la izquierda, cofre gris con rejillas, contrapeso amarillo con franja gris,
//   pluma curva amarilla con letrero «TRUCK», brazo amarillo, cucharón gris con dientes,
//   pistones negros con vástago cromado y torreta (baliza) naranja sobre la cabina.
//
// Jerarquía (nombres estables, consultables con getObjectByName):
//   excavadora (raíz, posición/rumbo en el suelo)
//   └ chassis
//     ├ track_left, track_right
//     └ turret_pivot (giro vertical)
//       ├ platform → cab, engine, counterweight, beacon
//       ├ boom_cylinder_l, boom_cylinder_r, stick_cylinder, bucket_cylinder (pistones entre anclajes)
//       └ boom_pivot (pasador de la pluma, eje transversal Z)
//         └ boom → stick_pivot → stick → bucket_pivot → bucket
//
// Ejes: frente = +X, arriba = +Y, derecha = +Z (la cabina va del lado izquierdo, −Z).
// Los pivotes se colocan en el centro del PASADOR, no en el centro de la pieza.

export function construirExcavadora(THREE, M) {
  const g = (name) => { const o = new THREE.Group(); o.name = name; return o; };
  const mat = {
    amarillo: new THREE.MeshStandardMaterial({ color: 0xf2b707, metalness: 0.35, roughness: 0.45 }),
    amarilloOscuro: new THREE.MeshStandardMaterial({ color: 0xd99a06, metalness: 0.35, roughness: 0.5 }),
    gris: new THREE.MeshStandardMaterial({ color: 0x8c9196, metalness: 0.45, roughness: 0.5 }),
    grisOscuro: new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.3, roughness: 0.75 }),
    goma: new THREE.MeshStandardMaterial({ color: 0x26282b, metalness: 0.05, roughness: 0.95 }),
    blanco: new THREE.MeshStandardMaterial({ color: 0xeef0f2, metalness: 0.2, roughness: 0.4 }),
    vidrio: new THREE.MeshStandardMaterial({ color: 0x15191f, metalness: 0.6, roughness: 0.12 }),
    cromo: new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 0.95, roughness: 0.18 }),
    negro: new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.4, roughness: 0.55 }),
    baliza: new THREE.MeshStandardMaterial({ color: 0xff8a1f, emissive: 0x000000, metalness: 0.1, roughness: 0.35 }),
  };

  const caja = (w, h, d, m, name) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (name) mesh.name = name;
    return mesh;
  };
  const cilindro = (r, largo, m, seg = 20) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, largo, seg), m);
    mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  };
  // Caja entre dos puntos del plano XY (para piezas inclinadas como la pluma curva).
  const barra = (a, b, alto, ancho, m) => {
    const largo = Math.hypot(b.x - a.x, b.y - a.y);
    const mesh = caja(largo, alto, ancho, m);
    mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    mesh.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
    return mesh;
  };
  const textoTextura = (texto, { color = '#c8102e', fondo = null, ancho = 256, alto = 64, fuente = 'bold 44px Arial' } = {}) => {
    const c = document.createElement('canvas'); c.width = ancho; c.height = alto;
    const x = c.getContext('2d');
    if (fondo) { x.fillStyle = fondo; x.fillRect(0, 0, ancho, alto); }
    x.fillStyle = color; x.font = fuente; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(texto, ancho / 2, alto / 2);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const calcomania = (texto, w, h, opciones) => {
    const m = new THREE.MeshStandardMaterial({ map: textoTextura(texto, opciones), transparent: true, roughness: 0.5, metalness: 0.1 });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    return p;
  };

  const raiz = g('excavadora');
  const chassis = g('chassis');
  raiz.add(chassis);

  // ---------------------------------------------------------------- orugas
  // Banda con tacos: textura de franjas que se desplaza según la distancia recorrida.
  function texturaOruga() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 32;
    const x = c.getContext('2d');
    x.fillStyle = '#2a2c30'; x.fillRect(0, 0, 256, 32);
    for (let i = 0; i < 16; i++) { x.fillStyle = '#17181b'; x.fillRect(i * 16, 0, 7, 32); x.fillStyle = '#3c3f44'; x.fillRect(i * 16 + 7, 0, 2, 32); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const periodoTaco = 0.004;    // m entre tacos (estimado de las fotos)

  function oruga(lado) {
    const grupo = g(lado < 0 ? 'track_left' : 'track_right');
    const L = M.largoOruga, H = M.altoOruga, W = M.anchoOruga, r = H / 2;
    const recto = L - H;
    const tex = texturaOruga();
    tex.repeat.set(recto / (periodoTaco * 16), 1);
    const banda = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.1, roughness: 0.9 });
    // tramos superior e inferior de la banda
    const sup = caja(recto, 0.002, W, banda); sup.position.set(0, H - 0.001, 0);
    const inf = caja(recto, 0.002, W, banda); inf.position.set(0, 0.001, 0);
    // extremos redondeados (rueda guía delante, catarina atrás)
    const extremo = (x, nombre) => {
      const e = g(nombre);
      const goma = cilindro(r, W, mat.goma, 28); goma.rotation.x = Math.PI / 2;
      const rin = cilindro(r * 0.62, W * 1.04, mat.gris, 24); rin.rotation.x = Math.PI / 2;
      // dientes de la catarina / rayos visibles
      for (let i = 0; i < 6; i++) {
        const rayo = caja(r * 1.1, r * 0.16, W * 1.06, mat.grisOscuro);
        rayo.rotation.z = (i * Math.PI) / 6; e.add(rayo);
      }
      e.add(goma, rin); e.position.set(x, r, 0);
      return e;
    };
    const delantera = extremo(recto / 2, `${grupo.name}_idler`);
    const trasera = extremo(-recto / 2, `${grupo.name}_sprocket`);
    // bastidor de la oruga (gris) con rodillos inferiores
    const bastidor = caja(recto * 0.92, H * 0.5, W * 0.7, mat.grisOscuro); bastidor.position.set(0, H * 0.5, 0);
    const rodillos = [];
    for (let i = 0; i < M.ruedasPorOruga; i++) {
      const rod = cilindro(H * 0.2, W * 1.02, mat.gris, 16); rod.rotation.x = Math.PI / 2;
      rod.position.set(-recto / 2 + (recto * (i + 0.5)) / M.ruedasPorOruga, H * 0.26, 0);
      rodillos.push(rod); grupo.add(rod);
    }
    // tacos laterales en relieve (como en las fotos)
    for (let i = 0; i < 9; i++) {
      const taco = caja(recto / 12, H * 0.18, 0.001, mat.goma);
      taco.position.set(-recto / 2 + (recto * (i + 0.5)) / 9, H * 0.5, lado * (W / 2 + 0.0005));
      grupo.add(taco);
    }
    grupo.add(sup, inf, delantera, trasera, bastidor);
    grupo.position.set(0, 0, (lado * M.separacionOrugas) / 2);
    grupo.userData = { tex, recto, r, rodillos, delantera, trasera, rRodillo: H * 0.2 };
    return grupo;
  }
  const izq = oruga(-1), der = oruga(1);
  chassis.add(izq, der);

  // bastidor central entre orugas y corona de giro
  const centro = caja(M.largoOruga * 0.55, M.altoOruga * 0.55, M.separacionOrugas - M.anchoOruga, mat.grisOscuro);
  centro.position.set(0, M.altoOruga * 0.55, 0);
  const corona = cilindro(M.anchoPlataforma * 0.36, M.alturaPlataforma - M.altoOruga * 0.8, mat.negro, 32);
  corona.position.set(0, (M.alturaPlataforma + M.altoOruga * 0.8) / 2, 0);
  chassis.add(centro, corona);

  // ---------------------------------------------------------------- plataforma giratoria
  const turret = g('turret_pivot');
  turret.position.set(0, M.alturaPlataforma, 0);
  chassis.add(turret);

  const plataforma = g('platform');
  turret.add(plataforma);
  const Lp = M.largoPlataforma, Ap = M.anchoPlataforma, Hp = M.altoPlataforma;
  const base = caja(Lp * 0.95, Hp * 0.28, Ap, mat.amarillo, 'platform_base'); base.position.set(-Lp * 0.05, Hp * 0.14, 0);
  // cofre del motor (gris con costados amarillos) detrás de la cabina y de la pluma
  const engine = g('engine');
  const costado = caja(Lp * 0.5, Hp * 0.62, Ap, mat.amarillo); costado.position.set(-Lp * 0.2, Hp * 0.28 + Hp * 0.31, 0);
  const tapa = caja(Lp * 0.46, Hp * 0.12, Ap * 0.86, mat.gris); tapa.position.set(-Lp * 0.2, Hp * 0.28 + Hp * 0.68, 0);
  for (let i = 0; i < 4; i++) {          // rejillas del cofre
    const rejilla = caja(Lp * 0.36, Hp * 0.03, 0.001, mat.grisOscuro);
    rejilla.position.set(-Lp * 0.2, Hp * 0.75, -Ap * 0.3 + i * Ap * 0.2); rejilla.rotation.x = Math.PI / 2; engine.add(rejilla);
  }
  const escape = cilindro(0.0015, Hp * 0.3, mat.negro, 10); escape.position.set(-Lp * 0.08, Hp * 1.05, Ap * 0.28);
  // bloque del motor elevado (gris) con rejilla inclinada, como en las fotos
  const bloque = caja(Lp * 0.26, Hp * 0.34, Ap * 0.62, mat.gris); bloque.position.set(-Lp * 0.12, Hp * 0.28 + Hp * 0.74 + Hp * 0.17, Ap * 0.06);
  for (let i = 0; i < 5; i++) {
    const aleta = caja(Lp * 0.012, Hp * 0.3, Ap * 0.6, mat.grisOscuro);
    aleta.position.set(-Lp * 0.22 + i * Lp * 0.045, Hp * 0.28 + Hp * 0.74 + Hp * 0.36, Ap * 0.06); aleta.rotation.z = 0.35; engine.add(aleta);
  }
  engine.add(costado, tapa, escape, bloque);
  // contrapeso trasero: amarillo con franja gris
  const counterweight = g('counterweight');
  const cw = caja(Lp * 0.16, Hp * 0.86, Ap * 1.0, mat.amarillo); cw.position.set(-Lp * 0.5 + Lp * 0.08, Hp * 0.43, 0);
  const franja = caja(Lp * 0.165, Hp * 0.16, Ap * 1.01, mat.gris); franja.position.set(-Lp * 0.5 + Lp * 0.08, Hp * 0.5, 0);
  counterweight.add(cw, franja);
  // cabina blanca del lado izquierdo, al frente
  const cab = g('cab');
  const C = M.cabina;
  const cuerpoCab = caja(C.largo, C.alto, C.ancho, mat.blanco); cuerpoCab.position.set(0, C.alto / 2, 0);
  const frente = caja(0.001, C.alto * 0.62, C.ancho * 0.82, mat.vidrio); frente.position.set(C.largo / 2 + 0.0005, C.alto * 0.6, 0);
  const latIzq = caja(C.largo * 0.62, C.alto * 0.5, 0.001, mat.vidrio); latIzq.position.set(C.largo * 0.08, C.alto * 0.62, -C.ancho / 2 - 0.0005);
  const latDer = latIzq.clone(); latDer.position.z = C.ancho / 2 + 0.0005;
  const techo = caja(C.largo * 1.06, 0.002, C.ancho * 1.06, mat.gris); techo.position.set(0, C.alto + 0.001, 0);
  // rejilla frontal inferior de la cabina (líneas grises de las fotos)
  for (let i = 0; i < 3; i++) {
    const linea = caja(0.001, 0.0012, C.ancho * 0.8, mat.gris);
    linea.position.set(C.largo / 2 + 0.001, C.alto * (0.16 + i * 0.07), 0); cab.add(linea);
  }
  const beacon = cilindro(0.002, 0.0035, mat.baliza, 14); beacon.name = 'beacon';
  beacon.position.set(-C.largo * 0.2, C.alto + 0.004, C.ancho * 0.25);
  cab.add(cuerpoCab, frente, latIzq, latDer, techo, beacon);
  cab.position.set(Lp * 0.5 - C.largo / 2 - Lp * 0.02, Hp * 0.28, -Ap / 2 + C.ancho / 2 + 0.001);
  // calcomanía «970» en el panel amarillo junto a la cabina
  const n970 = calcomania('970', 0.014, 0.0055, { color: '#ffffff', fuente: 'bold 52px Arial' });
  n970.position.set(Lp * 0.05, Hp * 0.62, -Ap / 2 - 0.0006); n970.rotation.y = Math.PI;
  plataforma.add(base, engine, counterweight, cab, n970);

  // ---------------------------------------------------------------- pluma, brazo y cucharón
  const boomPivot = g('boom_pivot');
  boomPivot.position.set(M.pasadorPluma.x, M.pasadorPluma.y, M.pasadorPluma.z);   // a la derecha de la cabina
  turret.add(boomPivot);
  const boom = g('boom');
  boomPivot.add(boom);
  const Lb = M.pluma;
  // pluma curva («banana»): dos tramos que se unen en el codo
  const codo = { x: Lb * 0.52, y: Lb * 0.17 };
  const fin = { x: Lb, y: 0 };
  const altoPluma = 0.0075, anchoPluma = 0.0065;
  boom.add(barra({ x: 0, y: 0 }, codo, altoPluma, anchoPluma, mat.amarillo));
  boom.add(barra(codo, fin, altoPluma * 0.9, anchoPluma, mat.amarillo));
  const nudo = cilindro(altoPluma * 0.55, anchoPluma, mat.amarillo, 18); nudo.rotation.x = Math.PI / 2; nudo.position.set(codo.x, codo.y, 0); boom.add(nudo);
  const pasadorPluma = cilindro(0.002, anchoPluma * 1.3, mat.cromo, 12); pasadorPluma.rotation.x = Math.PI / 2; boom.add(pasadorPluma);
  const truck = calcomania('TRUCK', 0.021, 0.0052, { color: '#d2122e', fuente: 'italic bold 46px Arial' });
  truck.position.set(codo.x * 0.62, codo.y * 0.62 + 0.0005, anchoPluma / 2 + 0.0004);
  truck.rotation.z = Math.atan2(codo.y, codo.x);
  const truck2 = truck.clone(); truck2.position.z = -anchoPluma / 2 - 0.0004; truck2.rotation.y = Math.PI; truck2.rotation.z = -truck.rotation.z;
  boom.add(truck, truck2);

  const stickPivot = g('stick_pivot');
  stickPivot.position.set(fin.x, fin.y, 0);
  boom.add(stickPivot);
  const stick = g('stick');
  stickPivot.add(stick);
  const Ls = M.brazo;
  stick.add(barra({ x: -0.006, y: 0 }, { x: Ls, y: 0 }, 0.0058, 0.0052, mat.amarillo));
  const pasadorBrazo = cilindro(0.0017, 0.0075, mat.cromo, 12); pasadorBrazo.rotation.x = Math.PI / 2; stickPivot.add(pasadorBrazo);

  const bucketPivot = g('bucket_pivot');
  bucketPivot.position.set(Ls, 0, 0);
  stick.add(bucketPivot);
  const bucket = g('bucket');
  // Espejo sobre el eje del brazo: la boca del cucharón mira hacia la máquina (retroexcavadora), como la unidad real.
  bucket.scale.y = -1;
  bucketPivot.add(bucket);
  const B = M.cucharon;
  // cucharón gris: placa trasera curva aproximada con 3 placas + laterales + dientes
  const placa = (a, b) => barra(a, b, 0.0014, B.ancho, mat.grisOscuro);
  const p0 = { x: 0, y: 0 }, p1 = { x: B.largo * 0.35, y: -B.alto * 0.55 }, p2 = { x: B.largo * 0.8, y: -B.alto * 0.75 }, p3 = { x: B.largo, y: -B.alto * 0.25 };
  bucket.add(placa(p0, p1), placa(p1, p2), placa(p2, p3));
  for (const z of [-B.ancho / 2, B.ancho / 2]) {
    const lateral = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([p0, p1, p2, p3].map(p => new THREE.Vector2(p.x, p.y)))), mat.grisOscuro);
    lateral.material = mat.grisOscuro.clone(); lateral.material.side = THREE.DoubleSide;
    lateral.position.z = z; lateral.castShadow = true; bucket.add(lateral);
  }
  for (let i = 0; i < 5; i++) {          // dientes
    const diente = new THREE.Mesh(new THREE.ConeGeometry(0.0012, 0.0034, 6), mat.gris);
    diente.castShadow = true;
    diente.position.set(p3.x + 0.001, p3.y + 0.0015, -B.ancho / 2 + (B.ancho * (i + 0.5)) / 5);
    diente.rotation.z = -Math.PI / 2 + 0.5;
    bucket.add(diente);
  }
  const pasadorCuch = cilindro(0.0014, B.ancho * 1.05, mat.cromo, 12); pasadorCuch.rotation.x = Math.PI / 2; bucketPivot.add(pasadorCuch);

  // ---------------------------------------------------------------- pistones (extensión visual entre anclajes)
  // Cada pistón: camisa negra + vástago cromado. Se recalcula cada fotograma entre dos anclajes
  // (Object3D vacíos) que viven en piezas distintas de la jerarquía.
  const anclas = [];
  function piston(nombre, padreA, posA, padreB, posB, radio) {
    const a = new THREE.Object3D(); a.position.copy(posA); padreA.add(a);
    const b = new THREE.Object3D(); b.position.copy(posB); padreB.add(b);
    const grupo = g(nombre);
    const camisa = cilindro(radio, 1, mat.negro, 14);
    const vastago = cilindro(radio * 0.55, 1, mat.cromo, 12);
    grupo.add(camisa, vastago);
    turret.add(grupo);
    anclas.push({ a, b, grupo, camisa, vastago });
  }
  const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);
  const zp = boomPivot.position.z;
  piston('boom_cylinder_l', turret, v(M.pasadorPluma.x + 0.014, M.pasadorPluma.y - 0.005, zp - 0.0048), boom, v(codo.x * 0.62, codo.y * 0.62 - 0.0038, -0.0048), 0.0019);
  piston('boom_cylinder_r', turret, v(M.pasadorPluma.x + 0.014, M.pasadorPluma.y - 0.005, zp + 0.0048), boom, v(codo.x * 0.62, codo.y * 0.62 - 0.0038, 0.0048), 0.0019);
  piston('stick_cylinder', boom, v(codo.x, codo.y + 0.0058, 0), stick, v(-0.006, 0.003, 0), 0.0016);
  piston('bucket_cylinder', stick, v(Ls * 0.15, 0.004, 0), bucket, v(0.002, 0.002, 0), 0.0013);

  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), arriba = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  function actualizarPistones() {
    turret.updateMatrixWorld(true);
    for (const p of anclas) {
      p.a.getWorldPosition(tmpA); p.b.getWorldPosition(tmpB);
      turret.worldToLocal(tmpA); turret.worldToLocal(tmpB);
      const largo = tmpA.distanceTo(tmpB);
      dir.subVectors(tmpB, tmpA).normalize();
      p.grupo.position.copy(tmpA);
      p.grupo.quaternion.setFromUnitVectors(arriba, dir);
      const lc = largo * 0.6, lv = largo * 0.55;
      p.camisa.scale.set(1, lc, 1); p.camisa.position.set(0, lc / 2, 0);
      p.vastago.scale.set(1, lv, 1); p.vastago.position.set(0, largo - lv / 2, 0);
    }
  }

  // ---------------------------------------------------------------- aplicar pose
  const RAD = Math.PI / 180;
  function aplicarPose(p) {
    raiz.position.set(p.x, 0, p.z);
    raiz.rotation.y = p.rumbo;
    turret.rotation.y = p.torreta * RAD;
    boomPivot.rotation.z = p.pluma * RAD;
    stickPivot.rotation.z = p.brazo * RAD;
    bucketPivot.rotation.z = p.cucharon * RAD;
    for (const [o, d] of [[izq, p.orugaIzq], [der, p.orugaDer]]) {
      const u = o.userData;
      u.tex.offset.x = -d / (periodoTaco * 16);
      for (const rod of u.rodillos) rod.rotation.y = -d / u.rRodillo;   // giro sobre su propio eje
      u.delantera.rotation.z = -d / u.r; u.trasera.rotation.z = -d / u.r;
    }
    actualizarPistones();
  }

  function luz(encendida) {
    mat.baliza.emissive.setHex(encendida ? 0xff6a00 : 0x000000);
    mat.baliza.emissiveIntensity = encendida ? 2.2 : 0;
  }

  // Dimensiones del modelo (para la tabla de desviaciones de la Prueba A).
  function medir() {
    aplicarPose({ x: 0, z: 0, rumbo: 0, torreta: 0, pluma: 0, brazo: 0, cucharon: 0, orugaIzq: 0, orugaDer: 0 });
    const caja3 = new THREE.Box3().setFromObject(chassis);
    const s = new THREE.Vector3(); caja3.getSize(s);
    return { largoChasis: s.x, anchoChasis: s.z, altoChasis: s.y };
  }

  return { raiz, aplicarPose, luz, medir, nodos: { chassis, izq, der, turret, boomPivot, stickPivot, bucketPivot, boom, stick, bucket } };
}
