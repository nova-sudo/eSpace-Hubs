/** The server says something every 10 seconds, if only that it is alive. This long without a word, it is gone. */
const SILENCE_MS = 35_000;

/** The next chunk, or null when none comes in time. */
function readWithin(reader, ms) {
  let timer;
  const silence = new Promise((resolve) => {
    timer = setTimeout(resolve, ms, null);
  });
  return Promise.race([reader.read(), silence]).finally(() => clearTimeout(timer));
}

/**
 * Reads a `text/event-stream` body and hands over each event's JSON. Returns
 * when it ends, or when the server has gone quiet without closing it, as a
 * restart behind a proxy can: whoever reads knows from the events whether the
 * answer was finished.
 */
export async function readEventStream(body, onEvent, silenceMs = SILENCE_MS) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const chunk = await readWithin(reader, silenceMs);
    if (!chunk) {
      reader.cancel().catch(() => {});
      return;
    }
    const { done, value } = chunk;
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = frames.pop();
    for (const frame of frames) {
      const data = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (data) onEvent(JSON.parse(data));
    }
    if (done) return;
  }
}
