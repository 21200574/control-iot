// Cámara: solo captura el MediaStream local. No graba ni transmite video.
export function compatible() {
  if (!window.isSecureContext) return 'La cámara exige HTTPS o localhost (contexto seguro).';
  if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador no ofrece getUserMedia.';
  return '';
}

export function crearCamara(video) {
  let stream = null;

  async function iniciar() {
    const problema = compatible();
    if (problema) throw new Error(problema);
    if (stream) return { ancho: video.videoWidth, alto: video.videoHeight };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    } catch (e) {
      throw new Error(({
        NotAllowedError: 'Permiso de cámara denegado. Habilítalo en el navegador y reintenta.',
        NotFoundError: 'No se encontró ninguna cámara.',
        NotReadableError: 'La cámara está en uso por otra aplicación.',
        OverconstrainedError: 'La cámara no cumple las restricciones solicitadas.',
      })[e.name] ?? `No se pudo abrir la cámara (${e.name}).`);
    }
    video.srcObject = stream;
    video.muted = true; video.playsInline = true;
    await new Promise((ok, fallo) => {
      const t = setTimeout(() => fallo(new Error('La cámara no entregó video a tiempo.')), 10000);
      video.onloadedmetadata = () => { clearTimeout(t); ok(); };
    }).catch(e => { detener(); throw e; });
    await video.play();
    return { ancho: video.videoWidth, alto: video.videoHeight };
  }

  function detener() {
    stream?.getTracks().forEach(t => t.stop());     // libera la cámara
    stream = null;
    video.srcObject = null;
  }

  return { iniciar, detener, activa: () => Boolean(stream) };
}
