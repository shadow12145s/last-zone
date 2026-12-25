/**
 * Procedural multi-layer instrumental soundtrack arrangements for LAST ZONE V1.0.
 * Each track is a 32-step (2-bar at 16th notes) loopable arrangement with:
 * - chords: sustained pad voicings triggered on steps 0, 8, 16, 24 (MIDI note numbers)
 * - bass: driving 16th/8th bassline MIDI notes (0 = rest)
 * - lead: melodic hook MIDI notes (0 = rest)
 * - arp: shimmering arpeggio MIDI notes (0 = rest)
 * - drums: bitmask strings of length 32 ('x' = hit, '.' = rest)
 */

export function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export const SOUNDTRACKS = Object.freeze({
  MENU: {
    id: 'MENU',
    title: 'Veyron Horizon',
    bpm: 112,
    steps: 32,
    padWave: 'sawtooth',
    padCutoff: 680,
    padGain: 0.045,
    bassWave: 'sawtooth',
    bassCutoff: 520,
    bassGain: 0.14,
    leadWave: 'triangle',
    leadCutoff: 2400,
    leadGain: 0.075,
    arpWave: 'sine',
    arpGain: 0.045,
    // Am -> F -> C -> G
    chords: {
      0: [57, 60, 64, 69],
      8: [53, 57, 60, 65],
      16: [48, 52, 55, 60],
      24: [55, 59, 62, 67],
    },
    bass: [
      33, 0, 33, 45, 33, 0, 33, 0,
      29, 0, 29, 41, 29, 0, 29, 0,
      36, 0, 36, 48, 36, 0, 36, 0,
      31, 0, 31, 43, 31, 0, 38, 35,
    ],
    lead: [
      69, 0, 0, 72, 76, 0, 74, 0,
      72, 0, 0, 69, 65, 0, 69, 0,
      67, 0, 0, 72, 76, 0, 79, 0,
      74, 0, 71, 0, 67, 0, 71, 0,
    ],
    arp: [
      69, 72, 76, 72, 69, 72, 76, 81,
      65, 69, 72, 69, 65, 69, 72, 77,
      67, 72, 76, 72, 67, 72, 76, 79,
      67, 71, 74, 71, 67, 71, 74, 79,
    ],
    kick:  'x...x...x...x...x...x...x...x...',
    snare: '....x.......x.......x.......x...',
    hat:   '..x...x...x...x...x...x...x...xx',
  },

  LOBBY: {
    id: 'LOBBY',
    title: 'Staging Signal',
    bpm: 102,
    steps: 32,
    padWave: 'triangle',
    padCutoff: 540,
    padGain: 0.055,
    bassWave: 'sine',
    bassCutoff: 360,
    bassGain: 0.16,
    leadWave: 'sine',
    leadCutoff: 1900,
    leadGain: 0.055,
    arpWave: 'triangle',
    arpGain: 0.032,
    // Dm -> Bb -> F -> C
    chords: {
      0: [50, 53, 57, 62],
      8: [46, 50, 53, 58],
      16: [53, 57, 60, 65],
      24: [48, 52, 55, 60],
    },
    bass: [
      38, 0, 0, 0, 38, 0, 45, 0,
      34, 0, 0, 0, 34, 0, 41, 0,
      41, 0, 0, 0, 41, 0, 48, 0,
      36, 0, 0, 0, 36, 0, 43, 0,
    ],
    lead: [
      69, 0, 0, 0, 65, 0, 67, 0,
      62, 0, 0, 0, 65, 0, 0, 0,
      72, 0, 0, 0, 69, 0, 65, 0,
      67, 0, 0, 64, 60, 0, 0, 0,
    ],
    arp: [
      62, 0, 65, 0, 69, 0, 74, 0,
      58, 0, 62, 0, 65, 0, 70, 0,
      65, 0, 69, 0, 72, 0, 77, 0,
      60, 0, 64, 0, 67, 0, 72, 0,
    ],
    kick:  'x.......x...x...x.......x...x...',
    snare: '........x...............x.......',
    hat:   '..x...x...x...x...x...x...x...x.',
  },

  GAMEPLAY: {
    id: 'GAMEPLAY',
    title: 'Last Zone Drop',
    bpm: 128,
    steps: 32,
    padWave: 'sawtooth',
    padCutoff: 780,
    padGain: 0.04,
    bassWave: 'sawtooth',
    bassCutoff: 640,
    bassGain: 0.16,
    leadWave: 'sawtooth',
    leadCutoff: 2200,
    leadGain: 0.068,
    arpWave: 'triangle',
    arpGain: 0.036,
    // Gm -> Eb -> Bb -> F
    chords: {
      0: [55, 58, 62, 67],
      8: [51, 55, 58, 63],
      16: [58, 62, 65, 70],
      24: [53, 57, 60, 65],
    },
    bass: [
      31, 31, 43, 31, 31, 43, 31, 34,
      27, 27, 39, 27, 27, 39, 27, 31,
      34, 34, 46, 34, 34, 46, 34, 39,
      29, 29, 41, 29, 29, 41, 29, 36,
    ],
    lead: [
      70, 0, 67, 0, 74, 0, 72, 70,
      67, 0, 63, 0, 70, 0, 67, 0,
      74, 0, 77, 0, 79, 0, 77, 74,
      72, 0, 69, 0, 65, 0, 69, 72,
    ],
    arp: [
      67, 70, 74, 79, 67, 70, 74, 70,
      63, 67, 70, 75, 63, 67, 70, 67,
      70, 74, 77, 82, 70, 74, 77, 74,
      65, 69, 72, 77, 65, 69, 72, 69,
    ],
    kick:  'x...x...x...x...x...x...x...x...',
    snare: '....x..x....x.......x..x....x.x.',
    hat:   'x.x.x.xxx.x.x.x.x.x.x.xxx.x.xxxx',
  },

  ZOMBIE: {
    id: 'ZOMBIE',
    title: 'Outbreak Protocol',
    bpm: 134,
    steps: 32,
    padWave: 'sawtooth',
    padCutoff: 520,
    padGain: 0.048,
    bassWave: 'sawtooth',
    bassCutoff: 560,
    bassGain: 0.18,
    leadWave: 'square',
    leadCutoff: 1450,
    leadGain: 0.05,
    arpWave: 'sawtooth',
    arpGain: 0.025,
    // Em -> F (Phrygian) -> Em -> D
    chords: {
      0: [52, 55, 59, 64],
      8: [53, 56, 60, 65],
      16: [52, 55, 59, 64],
      24: [50, 54, 57, 62],
    },
    bass: [
      28, 28, 28, 40, 28, 28, 31, 28,
      29, 29, 29, 41, 29, 29, 32, 29,
      28, 28, 28, 40, 28, 35, 31, 28,
      26, 26, 26, 38, 26, 29, 33, 35,
    ],
    lead: [
      76, 0, 77, 0, 76, 0, 71, 0,
      77, 0, 76, 0, 72, 0, 68, 0,
      76, 0, 79, 0, 77, 0, 76, 0,
      74, 0, 71, 0, 67, 0, 71, 74,
    ],
    arp: [
      64, 67, 71, 64, 65, 68, 72, 65,
      64, 67, 71, 64, 62, 66, 69, 62,
      64, 67, 71, 76, 65, 68, 72, 77,
      64, 67, 71, 76, 62, 66, 69, 74,
    ],
    kick:  'x..xx...x...x..xx..xx...x.x.x...',
    snare: '....x.......x..x....x.......x.xx',
    hat:   'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  },
});
