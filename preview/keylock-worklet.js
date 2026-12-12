/* DJ Up Key Lock: keeps a deck's musical key while its tempo changes.
   The deck still plays faster or slower (which raises or lowers the pitch); this processor shifts the
   pitch back by 1 / rate with two crossfading read heads on a short delay line.
   Each head is heard alone most of the time and the crossfades are short, so drums stay tight.
   It always delays the sound by the same amount (also when off), so both decks stay in time. */
const W_SEC = 0.05;   // read-head sweep window
const FADE = 0.12;    // part of the cycle spent crossfading at each end
class KeyLock extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1, minValue: 0.5, maxValue: 2, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.W = Math.round(W_SEC * sampleRate);
    this.size = 1 << Math.ceil(Math.log2(this.W * 2 + 256));
    this.buf = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0; this.ph = 0.25; this.mix = 0;
    // a plain delay with the same average lag as the shifter
    this.fixed = this.W * (0.5 + FADE) / 2;
  }
  gain(p) {
    // equal-power ramps: up over [0, FADE], full to 0.5, down over [0.5, 0.5 + FADE]
    if (p < FADE) return Math.sin((p / FADE) * Math.PI / 2);
    if (p < 0.5) return 1;
    if (p < 0.5 + FADE) return Math.cos(((p - 0.5) / FADE) * Math.PI / 2);
    return 0;
  }
  read(ch, d) {
    const b = this.buf[ch], m = this.size - 1;
    let x = this.w - d; const i = Math.floor(x), f = x - i;
    return b[i & m] * (1 - f) + b[(i + 1) & m] * f;
  }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0];
    const n = out[0] ? out[0].length : 128;
    const ratio = params.ratio[0];
    const on = Math.abs(ratio - 1) > 0.0005;
    const step = (1 - ratio) / this.W; // phase change per sample (delay grows when shifting down)
    const nc = Math.min(2, out.length);
    for (let s = 0; s < n; s++) {
      for (let c = 0; c < 2; c++) {
        const src = inp[c] || inp[0];
        this.buf[c][this.w & (this.size - 1)] = src ? src[s] : 0;
      }
      // glide between plain delay and shifter (~20 ms), so switching never clicks
      this.mix += ((on ? 1 : 0) - this.mix) * 0.0012;
      let p1 = this.ph, p2 = this.ph + 0.5; if (p2 >= 1) p2 -= 1;
      const g1 = this.gain(p1), g2 = this.gain(p2);
      for (let c = 0; c < nc; c++) {
        const plain = this.read(c, this.fixed);
        let y = plain;
        if (this.mix > 0.0001) {
          const sh = this.read(c, p1 * this.W + 1) * g1 + this.read(c, p2 * this.W + 1) * g2;
          y = plain + (sh - plain) * this.mix;
        }
        out[c][s] = y;
      }
      if (this.mix > 0.0001) { this.ph += step; if (this.ph >= 1) this.ph -= 1; else if (this.ph < 0) this.ph += 1; }
      this.w++;
    }
    return true;
  }
}
registerProcessor('djup-keylock', KeyLock);
