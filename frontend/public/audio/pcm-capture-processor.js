/* global AudioWorkletProcessor, registerProcessor */
/**
 * petri-pcm-capture — AudioWorkletProcessor for off-main-thread mono PCM capture.
 * Loaded same-origin from /audio/pcm-capture-processor.js so Electron CSP `script-src 'self'`
 * stays strict (no blob:/unsafe-eval needed). Zero dependencies.
 */
class PetriPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._bufferSize = 2048;
    this._buffer = new Float32Array(this._bufferSize);
    this._offset = 0;
    this.port.onmessage = (event) => {
      if (event && event.data && event.data.type === 'flush') {
        this._flush();
        this.port.postMessage({ type: 'flushed' });
      }
    };
  }

  _flush() {
    if (this._offset <= 0) return;
    const chunk = this._buffer.slice(0, this._offset);
    this._offset = 0;
    this.port.postMessage({ type: 'chunk', samples: chunk }, [chunk.buffer]);
  }

  process(inputs) {
    const input = inputs && inputs[0];
    const channel = input && input[0];
    if (!channel || channel.length === 0) return true;

    let read = 0;
    while (read < channel.length) {
      const remaining = this._bufferSize - this._offset;
      const toCopy = Math.min(remaining, channel.length - read);
      this._buffer.set(channel.subarray(read, read + toCopy), this._offset);
      this._offset += toCopy;
      read += toCopy;
      if (this._offset >= this._bufferSize) this._flush();
    }
    return true;
  }
}

registerProcessor('petri-pcm-capture', PetriPcmCaptureProcessor);
