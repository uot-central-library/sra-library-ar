// Spoken guidance with the phone's own voices (no network).
export function createVoice() {
  let on = false, spoken = '', blindTurn = null;
  const synth = () => globalThis.speechSynthesis;
  const reset = () => { spoken = ''; blindTurn = null; };
  return {
    reset,
    stop() { synth()?.cancel(); reset(); },
    toggle() {
      on = !on;
      reset();
      if (!on) synth()?.cancel();
      return on;
    },
    // Speaks when the step (key) changes, and once more if the first heading reading corrects the turn.
    announce({ key, turn, blind, text, lang }) {
      const corrected = key === spoken && !blind && blindTurn !== null && turn !== blindTurn;
      if (!on || !synth() || (key === spoken && !corrected)) return;
      spoken = key;
      blindTurn = blind ? turn : null;
      synth().cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      synth().speak(utterance);
    },
  };
}
