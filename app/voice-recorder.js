class VoiceRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.remaining = options.processorOptions.maxSamples;
    this.samples = new Int16Array(2048);
    this.used = 0;
    this.port.onmessage = () => this.finish();
  }

  flush() {
    if (!this.used) return;
    const buffer = this.samples.slice(0, this.used).buffer;
    this.port.postMessage(buffer, [buffer]);
    this.used = 0;
  }

  finish() {
    this.remaining = 0;
    this.flush();
    this.port.postMessage("finished");
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel || !this.remaining) return true;
    const count = Math.min(this.remaining, channel.length);
    for (let index = 0; index < count; index++) {
      const value = Math.max(-1, Math.min(1, channel[index]));
      this.samples[this.used++] = value * (value < 0 ? 32768 : 32767);
      if (this.used === this.samples.length) this.flush();
    }
    this.remaining -= count;
    if (!this.remaining) this.finish();
    return true;
  }
}

registerProcessor("voice-recorder", VoiceRecorder);
