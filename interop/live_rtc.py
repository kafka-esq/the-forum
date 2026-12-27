"""Single-use WebRTC transport for the terminal client.

Use a fresh blank Playwright page. The caller checks the signed descriptions,
pins, expiry, comparison and approvals. Only SDP and channel frames cross this
boundary. The handle belongs to the original document and dies on navigation.
"""
from contextlib import suppress

from pocket import Refuse


_TRANSPORT = r"""
() => {
  if (location.href !== 'about:blank' || window !== top || window.opener ||
      document.body.childNodes.length) throw Error();
  const pc = new RTCPeerConnection({iceServers: []});
  const label = 'common-room.v2', limit = 48 * 1024, high = 1024 * 1024;
  const encoder = new TextEncoder(), inbox = [], outbox = [];
  let dc, stage = 'fresh', connected = false, queued = 0, timer;

  function stop() {
    if (stage === 'closed') return;
    stage = 'closed';
    clearTimeout(timer);
    inbox.length = outbox.length = queued = 0;
    pc.close();
  }
  function check(ok = true) {
    if (stage === 'closed' || !ok) { stop(); throw Error(); }
  }
  // This client negotiates one route. A new route needs fresh consent.
  function status() {
    const states = [pc.connectionState, pc.iceConnectionState];
    if (states.some(s => ['closed','failed','disconnected'].includes(s))) stop();
    if (stage === 'linked' && dc?.readyState === 'open' &&
        pc.connectionState === 'connected' &&
        ['connected','completed'].includes(pc.iceConnectionState)) connected = true;
    if (connected && dc.readyState !== 'open') stop();
    return stage !== 'closed' && connected;
  }
  pc.onconnectionstatechange = pc.oniceconnectionstatechange = status;
  const sizeOf = text => typeof text === 'string' && text.length > 0 &&
    text.length <= limit ? encoder.encode(text).length : Infinity;

  // Bound the browser buffer and our FIFO independently. A missed low-water
  // callback must never leave queued data waiting indefinitely.
  function arm() { timer = setTimeout(() => flush(true), 15000); }
  function flush(expired = false) {
    if (!outbox.length) return;
    if (!status()) return stop();
    // A low-water event can arrive after later sends refilled the buffer.
    if (dc.bufferedAmount > high / 2) {
      if (expired) stop();
      return;
    }
    clearTimeout(timer);
    try {
      while (outbox.length && dc.bufferedAmount + outbox[0].size <= high) {
        const item = outbox.shift();
        dc.send(item.text);
        queued -= item.size;
      }
      if (outbox.length) arm();
    } catch { stop(); }
  }
  function attach(channel) {
    if (dc || channel.label !== label || !channel.ordered ||
        channel.maxRetransmits != null || channel.maxPacketLifeTime != null) {
      channel.close();
      return stop();
    }
    dc = channel;
    dc.onopen = status;
    dc.onclose = dc.onerror = stop;
    dc.bufferedAmountLowThreshold = high / 2;
    dc.onbufferedamountlow = () => flush();
    dc.onmessage = ({data}) => {
      if (stage === 'closed' || sizeOf(data) > limit || inbox.length >= 256) return stop();
      inbox.push(data);
    };
  }
  pc.ondatachannel = event => attach(event.channel);

  async function describe(offer) {
    check(stage === 'fresh');
    stage = 'preparing';
    if (offer === null) attach(pc.createDataChannel(label, {ordered: true}));
    else await pc.setRemoteDescription({type: 'offer', sdp: offer});
    await pc.setLocalDescription(offer === null ? await pc.createOffer() : await pc.createAnswer());
    await new Promise(resolve => {
      function done() {
        clearTimeout(end);
        pc.removeEventListener('icegatheringstatechange', ready);
        resolve();
      }
      function ready() { if (pc.iceGatheringState === 'complete') done(); }
      const end = setTimeout(done, 6000);
      pc.addEventListener('icegatheringstatechange', ready);
      ready();
    });
    check(stage === 'preparing');
    stage = offer === null ? 'waiting' : 'linked';
    return pc.localDescription.sdp;
  }
  return {
    describe,
    async accept(sdp) {
      check(stage === 'waiting');
      await pc.setRemoteDescription({type: 'answer', sdp});
      check(stage === 'waiting');
      stage = 'linked';
    },
    opened() {
      const ready = status();
      check();
      return ready;
    },
    poll() {
      return this.opened() ? inbox.splice(0) : [];
    },
    send(text) {
      const size = sizeOf(text);
      check(status() && size <= limit);
      if (!outbox.length && dc.bufferedAmount + size <= high) return dc.send(text);
      check(outbox.length < 256 && queued + size <= high);
      outbox.push({text, size});
      queued += size;
      if (outbox.length === 1) arm();
    },
    stop
  };
}
"""


class Channel:
    def __init__(self, page):
        try:
            self._handle = page.evaluate_handle(_TRANSPORT)
        except Exception:
            raise Refuse("Start a fresh browser with WebRTC support.") from None

    def _call(self, method, value=None):
        if self._handle is None:
            raise Refuse("The connection has ended.")
        try:
            return self._handle.evaluate("(api, [name, arg]) => api[name](arg)", [method, value])
        except Exception:
            # Never surface ICE, SDP or post text through a browser error.
            self.close()
            raise Refuse("Connection lost. Reconnect to catch up.") from None

    def describe(self, offer_sdp=None):
        return self._call("describe", offer_sdp)

    def accept(self, answer_sdp):
        self._call("accept", answer_sdp)

    def opened(self):
        return self._call("opened")

    def poll(self):
        return self._call("poll")

    def send(self, text):
        self._call("send", text)

    def close(self):
        handle, self._handle = self._handle, None
        if handle is not None:
            with suppress(Exception):
                handle.evaluate("api => api.stop()")
            with suppress(Exception):
                handle.dispose()
