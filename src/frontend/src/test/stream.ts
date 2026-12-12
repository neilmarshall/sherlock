/** Builds a streaming fetch Response whose body yields the given chunks (strings or raw bytes). */
export function streamingResponse(
  chunks: Array<string | Uint8Array>,
  init: ResponseInit = { status: 200 },
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
  return new Response(body, init);
}

/**
 * A streaming Response that emits `first`, then waits until `release()` is called before closing.
 * Lets a test observe in-progress (streaming) UI state.
 */
export function pendingStreamingResponse(first: string) {
  const encoder = new TextEncoder();
  let release: () => void = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(first));
      release = () => controller.close();
    },
  });
  return { response: new Response(body, { status: 200 }), release: () => release() };
}
