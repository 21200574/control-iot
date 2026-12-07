// Configuración del control por VOZ con IA (práctica 5.3). Servicio auxiliar en EC2 (/voice/*).
export const CONFIG_VOZ = {
    BASE: 'https://iot.leonardoalvarezperez.com',   // mismo dominio; el proxy envía /voice/* al puerto 8001
  RUTA: '/voice/interpret',
  RUTA_CONFIRMAR: '/voice/confirm',     // «sí» / «no» por voz
  SALUD: '/voice/salud',
  NOMBRE: 'Titán',         // nombre del asistente (como «Alexa»); se puede cambiar en la página
  FIN_ORDEN_MS: 2000,      // tras decir el nombre y la orden, 2 s callado = la orden terminó
  ESPERA_ORDEN_MS: 6000,   // si solo dices el nombre, espera la orden hasta 6 s
  ESPERA_RESPUESTA_MS: 8000, // si se pide confirmación, espera el «sí» / «no» hasta 8 s
  SILENCIO_MS: 900,        // modo audio (sin reconocimiento del navegador): silencio que corta la frase
  TIMEOUT_MS: 25000,
  MAX_MS: 8000,            // duración máxima de la grabación
  VIGENCIA_MS: 20000,      // una propuesta sin confirmar («sí») vence a los 20 s
  DUR_MIN: 500,            // pulso simulado permitido para movimientos
  DUR_MAX: 1000,
  SALUD_CADA_MS: 30000,
  PROVEEDORES: [
    { id: 'gemini', nombre: 'Google Gemini' },
    { id: 'groq', nombre: 'Groq (Whisper + chat)' },
    { id: 'reglas', nombre: 'Prueba sin IA (reglas)' },
  ],

};
