/**
 * vad-worker.ts — Web Worker for Silero VAD ONNX inference.
 *
 * Runs onnxruntime-web (WASM backend) off the main thread.
 * Receives PCM 16kHz frames, posts back VAD probability.
 *
 * Messages in:
 *   { type: "init", modelUrl: string }
 *   { type: "infer", samples: Float32Array(512), ts: number }
 *
 * Messages out:
 *   { type: "vad_ready" }
 *   { type: "vad", prob: number, ts: number }
 *   { type: "vad_error", message: string }
 */

import * as ort from "onnxruntime-web";

// ---------------------------------------------------------------------------
// Silero VAD v4 state
// ---------------------------------------------------------------------------

// Silero v4 state tensor shape: [2, 1, 128] — persisted across inferences.
const STATE_SHAPE: readonly number[] = [2, 1, 128];
const STATE_SIZE = 2 * 1 * 128;

let session: ort.InferenceSession | null = null;
let stateH = new Float32Array(STATE_SIZE);
let stateC = new Float32Array(STATE_SIZE);

// ---------------------------------------------------------------------------
// Worker configuration
// ---------------------------------------------------------------------------

// WASM backend, single thread (AudioWorklet context is single-threaded anyway).
ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

async function initSession(modelUrl: string): Promise<void> {
  session = await ort.InferenceSession.create(modelUrl, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  // Reset state tensors.
  stateH = new Float32Array(STATE_SIZE);
  stateC = new Float32Array(STATE_SIZE);
  self.postMessage({ type: "vad_ready" });
}

// ---------------------------------------------------------------------------
// Inference
// ---------------------------------------------------------------------------

async function infer(samples: Float32Array, ts: number): Promise<void> {
  if (session === null) {
    self.postMessage({ type: "vad_error", message: "session not initialised" });
    return;
  }

  // Silero v4 expects:
  //   input: [1, 512]  — float32 mono PCM at 16kHz
  //   h0:    [2,1,128] — LSTM hidden state
  //   c0:    [2,1,128] — LSTM cell state
  //   sr:    [1]       — sample rate scalar (16000)
  const inputTensor = new ort.Tensor("float32", samples, [1, 512]);
  const hTensor = new ort.Tensor("float32", new Float32Array(stateH), [2, 1, 128]);
  const cTensor = new ort.Tensor("float32", new Float32Array(stateC), [2, 1, 128]);
  const srTensor = new ort.Tensor("int64", BigInt64Array.from([BigInt(16000)]), [1]);

  const feeds: Record<string, ort.Tensor> = {
    input: inputTensor,
    h0: hTensor,
    c0: cTensor,
    sr: srTensor,
  };

  const results = await session.run(feeds);

  // Extract output probability.
  const outputKey = results["output"] !== undefined ? "output" : Object.keys(results)[0] ?? "output";
  const prob = (results[outputKey]?.data as Float32Array | undefined)?.[0] ?? 0;

  // Update state for next call.
  const hnKey = results["hn"] !== undefined ? "hn" : "h0";
  const cnKey = results["cn"] !== undefined ? "cn" : "c0";
  const hnData = results[hnKey]?.data as Float32Array | undefined;
  const cnData = results[cnKey]?.data as Float32Array | undefined;
  if (hnData !== undefined) stateH = new Float32Array(hnData);
  if (cnData !== undefined) stateC = new Float32Array(cnData);

  self.postMessage({ type: "vad", prob, ts });
}

// ---------------------------------------------------------------------------
// Message dispatch
// ---------------------------------------------------------------------------

type WorkerInMessage =
  | { type: "init"; modelUrl: string }
  | { type: "infer"; samples: Float32Array; ts: number };

self.onmessage = (ev: MessageEvent<WorkerInMessage>): void => {
  const msg = ev.data;
  if (msg.type === "init") {
    initSession(msg.modelUrl).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      self.postMessage({ type: "vad_error", message });
    });
  } else if (msg.type === "infer") {
    infer(msg.samples, msg.ts).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      self.postMessage({ type: "vad_error", message });
    });
  }
};
