// Adapters: where the state comes from. The face knows nothing about HTTP;
// an adapter hands it states ({ metrics, events }) and the page wires the two.
// Every adapter returns { close() } and calls `onState(state)` per state.

/** A fixed state, delivered once (examples, tests, server-rendered pages). */
export function fromObject(state, onState) {
  queueMicrotask(() => onState(state));
  return { close() {} };
}

/** A JSON endpoint asked on a period; an unchanged ETag costs a 304. */
export function fromPolling(url, onState, { intervalMs = 30_000, fetchImpl = globalThis.fetch, onError } = {}) {
  let etag = null;
  let timer = null;
  let closed = false;
  const tick = async () => {
    try {
      const headers = { Accept: "application/json" };
      if (etag) headers["If-None-Match"] = etag;
      const resp = await fetchImpl(url, { headers, cache: "no-cache" });
      if (resp.status === 200) {
        etag = resp.headers.get("ETag");
        onState(await resp.json());
      } else if (resp.status !== 304) {
        throw new Error(`HTTP ${resp.status}`);
      }
    } catch (err) {
      onError?.(err);
    } finally {
      if (!closed) timer = setTimeout(tick, intervalMs);
    }
  };
  void tick();
  return {
    close() {
      closed = true;
      clearTimeout(timer);
    },
  };
}

/**
 * Server-sent events: a `status` event carries a whole state, a
 * `face.event` one event ({ kind, valence, at }). EventSource reconnects by
 * itself and sends Last-Event-ID.
 */
export function fromSse(url, onState, { onEvent, onError, EventSourceImpl = globalThis.EventSource, statusEvent = "status", faceEvent = "face.event" } = {}) {
  if (typeof EventSourceImpl !== "function") throw new Error("EventSource is not available");
  const source = new EventSourceImpl(url);
  source.addEventListener(statusEvent, (e) => onState(JSON.parse(e.data)));
  if (onEvent) source.addEventListener(faceEvent, (e) => onEvent(JSON.parse(e.data)));
  if (onError) source.onerror = onError;
  return { close: () => source.close() };
}
