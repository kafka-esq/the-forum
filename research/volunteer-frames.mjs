// Research transport for one explicitly approved leg. The underlying
// private ordered connection supplies its own sender and receiver.
// A full row can exceed 87,000 ASCII characters. Use one or two pieces
// below the existing 49,152-byte Forum frame limit. No arbitrary routes.
const width = 44000, max = 87600;
const invalid = () => Error('Unusable volunteer frame.');
const alphabet = /^[0-9A-Za-z_{}":,-]+$/;

export function volunteerFrames({signal, send, deliver, stop}) {
  if (signal.aborted) throw invalid();
  let sent = 0, next = 1, prefix = '', timer, wall, mono, closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    prefix = '';
    signal.removeEventListener('abort', close);
    stop();
  }
  signal.addEventListener('abort', close, {once:true});
  // Timer tasks may still be suspended when an ordered leg wakes up.
  function refresh() {
    if (prefix && (Date.now() >= wall || performance.now() >= mono)) close();
    return !closed;
  }
  function write(packet) {
    if (!refresh()) return false;
    try {
      const text = JSON.stringify(packet);
      if (++sent > 512 || !text || text.length > max || !alphabet.test(text)) throw invalid();
      const last = text.length > width ? 1 : 0;
      for (let i = 0; i <= last; i++) {
        const data = text.slice(i * width, (i+1) * width);
        if (closed || !send({type:'HELP1', n:sent, i, last, data})) throw invalid();
      }
      return true;
    } catch { close(); return false; }
  }
  function read(frame) {
    if (!refresh()) return false;
    try {
      const {type, n, i, last, data} = frame;
      if (type !== 'HELP1' || Object.keys(frame).length !== 5 ||
          next > 512 || n !== next || i !== (prefix ? 1 : 0) ||
          (last !== 0 && last !== 1) || i > last ||
          typeof data !== 'string' || data.length > width ||
          prefix.length + data.length > max || !alphabet.test(data)) throw invalid();
      if (i < last) {
        if (data.length !== width) throw invalid();
        wall = Date.now() + 5000;
        mono = performance.now() + 5000;
        prefix = data;
        timer = setTimeout(close, 5000);
      } else {
        clearTimeout(timer);
        const text = prefix + data;
        prefix = '';
        next++;
        const packet = JSON.parse(text);
        if (JSON.stringify(packet) !== text) throw invalid();
        deliver(packet);
      }
      return true;
    } catch { close(); return false; }
  }
  return Object.freeze({write, read, close, refresh});
}
