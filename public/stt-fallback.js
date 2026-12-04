// stt-fallback.js — backup speech-to-text when Deepgram cannot connect.
// Added 2026-12-04 after a Deepgram outage. Uses OpenAI Realtime transcription
// over WebRTC with a short-lived key from /api/realtime-token (the real
// OPENAI_API_KEY stays on the server). The page calls:
//   SttFallback.start({ stream, language, onFinal, onInterim, onStatus })
//   SttFallback.stop()
// onFinal(text) receives each completed utterance; the page feeds it into the
// same pipeline as a Deepgram final transcript.
(function () {
  let pc = null, dc = null, active = false, partial = "";

  async function start({ stream, language, onFinal, onInterim, onStatus }) {
    stop();
    const t = await fetch("/api/realtime-token", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ language: language || "" }),
    });
    const td = await t.json().catch(() => ({}));
    if (!t.ok || !td.value) throw new Error("Backup transcription token failed: " + (td.error || t.status));

    pc = new RTCPeerConnection();
    const track = stream.getAudioTracks()[0];
    if (!track) throw new Error("No microphone track for backup transcription");
    pc.addTrack(track, stream);
    dc = pc.createDataChannel("oai-events");
    dc.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === "conversation.item.input_audio_transcription.delta") {
        partial += m.delta || ""; onInterim && onInterim(partial);
      } else if (m.type === "conversation.item.input_audio_transcription.completed") {
        const text = (m.transcript || "").trim(); partial = "";
        if (text) onFinal(text);
      } else if (m.type === "error") {
        console.error("[stt-fallback]", m.error || m);
      }
    };
    pc.onconnectionstatechange = () => {
      onStatus && onStatus(pc ? pc.connectionState : "closed");
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const r = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST", body: offer.sdp,
      headers: { Authorization: "Bearer " + td.value, "Content-Type": "application/sdp" },
    });
    if (!r.ok) { const raw = await r.text(); stop(); throw new Error("Backup transcription connect failed: " + r.status + " " + raw.slice(0, 200)); }
    await pc.setRemoteDescription({ type: "answer", sdp: await r.text() });
    await new Promise((res, rej) => {
      const to = setTimeout(() => rej(new Error("Backup transcription timed out")), 10000);
      if (dc.readyState === "open") { clearTimeout(to); res(); }
      dc.onopen = () => { clearTimeout(to); res(); };
    });
    active = true;
  }

  function stop() {
    active = false; partial = "";
    try { dc && dc.close(); } catch (e) {}
    try { pc && pc.getSenders().forEach((s) => { try { pc.removeTrack(s); } catch (e) {} }); } catch (e) {}
    try { pc && pc.close(); } catch (e) {}
    pc = null; dc = null;
  }

  window.SttFallback = { start, stop, isActive: () => active };
})();
