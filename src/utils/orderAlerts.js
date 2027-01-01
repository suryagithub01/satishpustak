// Real-time New Order Alert Module: Loud Multi-Pulse Buzzer + Strong Vibration + Voice Announcement

let sharedAudioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function unlockOrderAudio() {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  } catch {
    // ignore audio unlock errors
  }
}

export function playLoudOrderBuzzer() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    // 3 loud, unmistakable ascending shop-partner alert pulses
    const pulses = [
      { start: 0.0, freqs: [880, 1108.73], dur: 0.22 },
      { start: 0.28, freqs: [1046.5, 1318.51], dur: 0.22 },
      { start: 0.56, freqs: [1174.66, 1567.98], dur: 0.34 },
    ];

    pulses.forEach(({ start, freqs, dur }) => {
      freqs.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + start);

        gain.gain.setValueAtTime(0.001, now + start);
        gain.gain.exponentialRampToValueAtTime(0.32, now + start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      });
    });
  } catch {
    // ignore Web Audio errors
  }
}

export function triggerStrongVibration() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([300, 120, 300, 120, 500, 150, 350]);
    }
  } catch {
    // ignore vibration errors
  }
}

export function announceNewOrderVoice(order = {}, lang = 'en-IN') {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();

    const customer = String(order.customerName || 'a customer').trim();
    const total = Math.round(Number(order.total) || 0);
    const orderNum = String(order.orderNumber || '').replace(/[^a-zA-Z0-9]/g, ' ').trim();

    const text =
      lang === 'hi-IN'
        ? `Naya order aaya hai! ${customer} ka ${total} rupaye ka order.`
        : `New order received!${orderNum ? ` Order ${orderNum}` : ''} from ${customer} for ${total} rupees.`;

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang === 'hi-IN' ? 'hi-IN' : 'en-IN';
    utterance.rate = 0.96;
    utterance.pitch = 1.05;
    utterance.volume = 1;

    const voices = window.speechSynthesis.getVoices?.() || [];
    const matched = voices.find((v) => v.lang?.toLowerCase().startsWith(utterance.lang.toLowerCase().slice(0, 2)));
    if (matched) utterance.voice = matched;

    window.speechSynthesis.speak(utterance);
  } catch {
    // ignore speech synthesis errors
  }
}

export function fireNewOrderAlert(
  order = {},
  { soundEnabled = true, voiceEnabled = true, voiceLang = 'en-IN' } = {}
) {
  triggerStrongVibration();
  if (soundEnabled) {
    playLoudOrderBuzzer();
  }
  if (voiceEnabled) {
    // Delay voice slightly so it plays cleanly right after the loud buzzer
    setTimeout(() => announceNewOrderVoice(order, voiceLang), soundEnabled ? 950 : 50);
  }
}
