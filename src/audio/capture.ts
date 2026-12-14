/**
 * Audio input for the engine: the microphone with all voice processing turned off, or a
 * recording played through the speakers (judge demo). Both go through the same capture worklet.
 */

export type MicError = 'blocked' | 'no-mic' | 'insecure' | 'unsupported' | 'busy' | 'unknown';

export class MicOpenError extends Error {
  constructor(readonly kind: MicError, message: string) {
    super(message);
  }
}

export interface Chunk {
  samples: Float32Array;
  /** AudioContext time of the first sample. */
  time: number;
}

export interface Capture {
  ctx: AudioContext;
  sampleRate: number;
  /** What the browser actually applied (constraints are only requests). */
  appliedSettings: string;
  onChunk(fn: (c: Chunk) => void): void;
  /** Called if the microphone is taken away (permission revoked, device unplugged). */
  onEnded(fn: () => void): void;
  stop(): Promise<void>;
}

const WORKLET_URL = new URL('capture-worklet.js', document.baseURI).href;

export function describeMicError(kind: MicError): string {
  switch (kind) {
    case 'blocked':
      return 'The microphone is blocked. Allow it in your browser\'s site settings for Say Bas, then try again.';
    case 'no-mic':
      return 'No microphone was found on this device.';
    case 'insecure':
      return 'The microphone only works over a secure (https) connection.';
    case 'unsupported':
      return 'This browser cannot capture sound. Please use Chrome on Android.';
    case 'busy':
      return 'Another app is using the microphone. Close it and try again.';
    default:
      return 'The microphone could not be started.';
  }
}

function classify(err: unknown): MicOpenError {
  const name = (err as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return new MicOpenError('blocked', describeMicError('blocked'));
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new MicOpenError('no-mic', describeMicError('no-mic'));
  if (name === 'NotReadableError' || name === 'AbortError') return new MicOpenError('busy', describeMicError('busy'));
  return new MicOpenError('unknown', describeMicError('unknown'));
}

async function attachWorklet(ctx: AudioContext, source: AudioNode, listeners: ((c: Chunk) => void)[]): Promise<AudioNode> {
  if (ctx.audioWorklet) {
    await ctx.audioWorklet.addModule(WORKLET_URL);
    const node = new AudioWorkletNode(ctx, 'say-bas-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    node.port.onmessage = (e: MessageEvent<Chunk>) => {
      for (const fn of listeners) fn(e.data);
    };
    source.connect(node);
    // Keep the node pulled by the graph without making it audible.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(ctx.destination);
    return node;
  }
  // Fallback for old browsers without AudioWorklet.
  const proc = ctx.createScriptProcessor(1024, 1, 1);
  proc.onaudioprocess = (e) => {
    const samples = new Float32Array(e.inputBuffer.getChannelData(0));
    for (const fn of listeners) fn({ samples, time: e.playbackTime - samples.length / ctx.sampleRate });
  };
  source.connect(proc);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  proc.connect(mute).connect(ctx.destination);
  return proc;
}

export async function openMic(): Promise<Capture> {
  if (!window.isSecureContext) throw new MicOpenError('insecure', describeMicError('insecure'));
  if (!navigator.mediaDevices?.getUserMedia) throw new MicOpenError('unsupported', describeMicError('unsupported'));
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
  } catch (err) {
    throw classify(err);
  }
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    if (ctx.state === 'suspended') await ctx.resume();
    return await wireMic(stream, ctx);
  } catch (err) {
    // Do not leave the microphone on (and its indicator showing) if the audio graph failed.
    stream.getTracks().forEach((t) => t.stop());
    await ctx?.close().catch(() => undefined);
    throw err instanceof MicOpenError ? err : new MicOpenError('unsupported', describeMicError('unsupported'));
  }
}

async function wireMic(stream: MediaStream, ctx: AudioContext): Promise<Capture> {
  const track = stream.getAudioTracks()[0];
  const s = track.getSettings() as MediaTrackSettings & { sampleRate?: number };
  const applied = [
    `echoCancellation=${String(s.echoCancellation ?? 'unknown')}`,
    `noiseSuppression=${String(s.noiseSuppression ?? 'unknown')}`,
    `autoGainControl=${String(s.autoGainControl ?? 'unknown')}`,
    `micRate=${s.sampleRate ?? 'unknown'}`,
    `ctxRate=${ctx.sampleRate}`,
  ].join(' ');
  const listeners: ((c: Chunk) => void)[] = [];
  const ended: (() => void)[] = [];
  const src = ctx.createMediaStreamSource(stream);
  const node = await attachWorklet(ctx, src, listeners);
  track.addEventListener('ended', () => ended.forEach((fn) => fn()));
  return {
    ctx,
    sampleRate: ctx.sampleRate,
    appliedSettings: applied,
    onChunk: (fn) => listeners.push(fn),
    onEnded: (fn) => ended.push(fn),
    stop: async () => {
      node.disconnect();
      src.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => undefined);
    },
  };
}

/** Plays a recording through the speakers and feeds the same samples to the engine. */
export async function openRecording(samples: Float32Array, sampleRate: number): Promise<Capture & { start(): void; onPlaybackEnd(fn: () => void): void }> {
  // Run at the recording's own rate when the browser allows it, so the engine hears exactly the
  // recorded samples (no resampling) and the demo gives the same result on every computer.
  let ctx: AudioContext;
  try {
    ctx = new AudioContext({ latencyHint: 'interactive', sampleRate });
  } catch {
    ctx = new AudioContext({ latencyHint: 'interactive' });
  }
  try {
    return await wireRecording(ctx, samples, sampleRate);
  } catch (err) {
    await ctx.close().catch(() => undefined);
    throw err;
  }
}

async function wireRecording(ctx: AudioContext, samples: Float32Array, sampleRate: number): ReturnType<typeof openRecording> {
  if (ctx.state === 'suspended') await ctx.resume();
  const buffer = ctx.createBuffer(1, samples.length, sampleRate);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  const listeners: ((c: Chunk) => void)[] = [];
  const playbackEnd: (() => void)[] = [];
  const node = await attachWorklet(ctx, src, listeners);
  src.onended = () => playbackEnd.forEach((fn) => fn());
  return {
    ctx,
    sampleRate: ctx.sampleRate,
    appliedSettings: 'recording',
    onChunk: (fn: (c: Chunk) => void) => listeners.push(fn),
    onEnded: () => undefined,
    onPlaybackEnd: (fn) => playbackEnd.push(fn),
    start: () => src.start(),
    stop: async () => {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      node.disconnect();
      await ctx.close().catch(() => undefined);
    },
  };
}
