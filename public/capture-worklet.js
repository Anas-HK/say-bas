/**
 * Say Bas capture worklet: copies raw microphone samples (channel 0) to the main thread in
 * blocks of about 21 ms, with the audio-clock time of the first sample. It does no processing.
 */
class SayBasCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1024);
    this.filled = 0;
    this.blockStart = 0;
  }

  process(inputs) {
    const input = inputs[0];
    const ch = input && input[0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        if (this.filled === 0) this.blockStart = currentTime + i / sampleRate;
        this.block[this.filled++] = ch[i];
        if (this.filled === this.block.length) {
          this.port.postMessage({ samples: this.block, time: this.blockStart }, [this.block.buffer]);
          this.block = new Float32Array(1024);
          this.filled = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('say-bas-capture', SayBasCapture);
