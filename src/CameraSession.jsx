import { useEffect, useRef, useState } from "react";

async function postCamera(body) {
  const response = await fetch("/api/camera", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Sesi kamera tidak dapat diperbarui.");
  return data;
}

function CameraSession({ session, isAdmin, currentUserId, onClose }) {
  const participantRole = isAdmin ? "admin" : "user";
  const initiatorRole = session.initiatorRole || "admin";
  const isInitiator = session.callerId
    ? session.callerId === currentUserId
    : participantRole === initiatorRole;
  const peerUsername = session.callerId
    ? isInitiator ? session.calleeUsername : session.callerUsername
    : isAdmin ? session.username : "admin";
  const [remoteStream, setRemoteStream] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [connectionStatus, setConnectionStatus] = useState(
    session.mode === "video" ? `Menunggu video dari ${peerUsername}...` : "Menunggu video dari user...",
  );
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const peerRef = useRef(null);
  const streamRef = useRef(null);
  const pollTimerRef = useRef(null);
  const pollBusyRef = useRef(false);
  const pollFailuresRef = useRef(0);
  const cursorRef = useRef("");
  const stoppedRef = useRef(false);
  const pendingCandidatesRef = useRef([]);
  const turnConfiguredRef = useRef(false);

  useEffect(() => {
    const video = remoteVideoRef.current;
    if (!video) return;
    video.srcObject = remoteStream;
    if (remoteStream) {
      video.play().then(() => setConnectionStatus("Video tersambung."))
        .catch(() => setError("Browser tidak dapat memutar media. Tekan putar pada video."));
    }
  }, [remoteStream]);

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  async function sendSignal(type, data) {
    await postCamera({ action: "signal", sessionId: session.id, type, data });
  }

  async function createPeer(stream) {
    const configResponse = await fetch("/api/camera?iceConfig=1");
    const config = await configResponse.json();
    if (!configResponse.ok) throw new Error(config.error || "Konfigurasi koneksi video tidak dapat dimuat.");
    if (stoppedRef.current) throw new Error("Sesi kamera telah dihentikan.");
    turnConfiguredRef.current = config.turnConfigured;
    const peer = new RTCPeerConnection({
      iceServers: config.iceServers,
    });
    peerRef.current = peer;
    peer.onicecandidate = (event) => {
      if (event.candidate && !stoppedRef.current) {
        sendSignal("candidate", event.candidate.toJSON()).catch((requestError) => {
          if (!stoppedRef.current) setError(requestError.message);
        });
      }
    };
    peer.ontrack = (event) => {
      setRemoteStream(event.streams[0] || new MediaStream([event.track]));
      setConnectionStatus("Stream diterima, menyiapkan video...");
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") setConnectionStatus("Koneksi video aktif.");
      if (peer.connectionState === "disconnected") setConnectionStatus("Koneksi terputus, mencoba menyambung kembali...");
      if (peer.connectionState === "failed") {
        setConnectionStatus("Koneksi video gagal.");
        setError(iceFailureMessage());
      }
    };
    peer.oniceconnectionstatechange = () => {
      if (peer.iceConnectionState === "failed") {
        setConnectionStatus("Koneksi jaringan gagal.");
        setError(iceFailureMessage());
      }
    };
    if (stream) {
      setLocalStream(stream);
      for (const track of stream.getTracks()) peer.addTrack(track, stream);
    } else {
      peer.addTransceiver("video", { direction: "recvonly" });
    }
    return peer;
  }

  function iceFailureMessage() {
    return turnConfiguredRef.current
      ? "Koneksi tetap gagal meski TURN aktif. Periksa alamat dan kredensial layanan TURN."
      : "Koneksi gagal dan TURN belum dikonfigurasi. Atur kredensial coturn atau Metered Open Relay.";
  }

  async function handleSignal(signal, peer) {
    if (signal.type === "offer" && !isInitiator) {
      await peer.setRemoteDescription(signal.data);
      for (const candidate of pendingCandidatesRef.current) {
        await peer.addIceCandidate(candidate);
      }
      pendingCandidatesRef.current = [];
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await sendSignal("answer", {
        type: peer.localDescription.type,
        sdp: peer.localDescription.sdp,
      });
    } else if (signal.type === "answer" && isInitiator) {
      await peer.setRemoteDescription(signal.data);
      for (const candidate of pendingCandidatesRef.current) {
        await peer.addIceCandidate(candidate);
      }
      pendingCandidatesRef.current = [];
    } else if (signal.type === "candidate") {
      const candidate = new RTCIceCandidate(signal.data);
      if (peer.remoteDescription) await peer.addIceCandidate(candidate);
      else pendingCandidatesRef.current.push(candidate);
    }
  }

  function startPolling(peer) {
    if (pollTimerRef.current) return;
    const poll = async () => {
      if (pollBusyRef.current || stoppedRef.current) return;
      pollBusyRef.current = true;
      try {
        const query = new URLSearchParams({ sessionId: session.id });
        if (cursorRef.current) query.set("after", cursorRef.current);
        const response = await fetch(`/api/camera?${query}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Sinyal video tidak dapat dimuat.");
        if (stoppedRef.current) return;
        pollFailuresRef.current = 0;
        if (["ended", "rejected"].includes(data.session.status)) {
          stopPeer();
          onClose(session.id);
          return;
        }
        for (const signal of data.signals) {
          cursorRef.current = signal.id;
          const isOwnSignal = signal.senderId
            ? signal.senderId === currentUserId
            : signal.senderRole === participantRole;
          if (!isOwnSignal) {
            await handleSignal(signal, peer);
          }
        }
        setError("");
      } catch (requestError) {
        if (!stoppedRef.current) {
          setError(requestError.message);
          pollFailuresRef.current += 1;
          if (pollFailuresRef.current >= 5) {
            stopPeer();
            postCamera({ action: "stop", sessionId: session.id }).catch(() => {});
            onClose(session.id);
          }
        }
      } finally {
        pollBusyRef.current = false;
      }
    };
    poll();
    pollTimerRef.current = window.setInterval(poll, 1200);
  }

  function stopPeer(updateUi = true) {
    stoppedRef.current = true;
    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    pollTimerRef.current = null;
    peerRef.current?.close();
    peerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (updateUi) {
      setRemoteStream(null);
      setLocalStream(null);
    }
  }

  useEffect(() => {
    if (!isInitiator || !["accepted", "active"].includes(session.status) || peerRef.current) return;
    stoppedRef.current = false;
    try {
      if (!window.RTCPeerConnection) throw new Error("Browser ini tidak mendukung video real-time.");
      const localMedia = session.mode === "video"
        ? navigator.mediaDevices?.getUserMedia({ video: true, audio: true })
        : Promise.resolve(null);
      if (!localMedia) throw new Error("Browser ini tidak mendukung akses kamera dan mikrofon. Buka aplikasi melalui HTTPS.");
      localMedia
        .then((stream) => {
          if (stoppedRef.current) {
            stream?.getTracks().forEach((track) => track.stop());
            return null;
          }
          streamRef.current = stream;
          return createPeer(stream);
        })
        .then((peer) => {
          if (!peer) return;
          if (stoppedRef.current) {
            peer.close();
            return;
          }
          startPolling(peer);
          return peer.createOffer()
            .then((offer) => peer.setLocalDescription(offer))
            .then(() => sendSignal("offer", {
              type: peer.localDescription.type,
              sdp: peer.localDescription.sdp,
            }));
        })
        .catch((requestError) => {
          if (!stoppedRef.current) {
            setError(requestError.message);
            stopPeer();
            postCamera({ action: "stop", sessionId: session.id }).catch(() => {});
          }
        });
    } catch (requestError) {
      setError(requestError.message);
      stopPeer();
    }
  }, [session.id, session.status, isInitiator]);

  useEffect(() => () => {
    const shouldNotify = !stoppedRef.current;
    stopPeer(false);
    if (shouldNotify) {
      postCamera({ action: "stop", sessionId: session.id }).catch(() => {});
    }
  }, [session.id]);

  async function acceptRequest() {
    setBusy(true);
    setError("");
    let stream;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Browser ini tidak mendukung akses kamera dan mikrofon. Buka aplikasi melalui HTTPS.");
      }
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "user" } },
        audio: session.mode === "video",
      });
      await postCamera({ action: "accept", sessionId: session.id });
      stoppedRef.current = false;
      streamRef.current = stream;
      const peer = await createPeer(stream);
      startPolling(peer);
    } catch (requestError) {
      stream?.getTracks().forEach((track) => track.stop());
      setError(requestError.message || "Kamera tidak dapat diakses.");
      if (stream) {
        postCamera({ action: "stop", sessionId: session.id }).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  async function finish(action) {
    setBusy(true);
    setError("");
    try {
      await postCamera({ action, sessionId: session.id });
      stopPeer();
      onClose(session.id);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  const title = session.mode === "video"
    ? `${isInitiator ? "Video call" : "Undangan video call"} · ${peerUsername}`
    : isAdmin ? `Kamera depan · ${session.username}` : "Permintaan akses kamera depan";

  return (
    <section className="camera-session" aria-live="polite">
      <div className="camera-session-heading">
        <div>
          <strong>{title}</strong>
          <small>
            {session.status === "requested" && isInitiator && (session.mode === "video"
              ? `Menunggu ${peerUsername} menerima panggilan.`
              : "Menunggu persetujuan user.")}
            {session.status === "requested" && !isInitiator && (session.mode === "video"
              ? `${session.callerUsername || "Pengguna"} mengundang Anda untuk panggilan video dan suara. Kamera dan mikrofon belum aktif.`
              : "Admin meminta akses kamera. Kamera belum aktif.")}
            {["accepted", "active"].includes(session.status) && isAdmin && connectionStatus}
            {["accepted", "active"].includes(session.status) && !isAdmin && (session.mode === "video"
              ? connectionStatus
              : "Kamera aktif dan mengirim video. Hanya admin yang melihat stream.")}
            {session.status === "rejected" && "Permintaan ditolak oleh user."}
            {session.status === "ended" && "Sesi kamera telah berakhir."}
          </small>
        </div>
        {["accepted", "active"].includes(session.status) && (
          <span className="camera-live-badge">{session.mode === "video" ? "PANGGILAN AKTIF" : "KAMERA AKTIF"}</span>
        )}
      </div>
      {["accepted", "active"].includes(session.status) && (
        <div className={session.mode === "video" ? "video-call-grid" : ""}>
          {(!isAdmin || session.mode === "video") && (
            <video
              ref={remoteVideoRef}
              className="camera-video"
              autoPlay
              playsInline
              aria-label={`Video ${peerUsername}`}
            />
          )}
          {session.mode === "video" && localStream && (
            <video
              ref={localVideoRef}
              className="camera-video video-call-local"
              autoPlay
              muted
              playsInline
              aria-label="Pratinjau video Anda"
            />
          )}
        </div>
      )}
      {error && <p className="camera-error" role="alert">{error}</p>}
      <div className="camera-session-actions">
        {session.status === "requested" && !isInitiator && (
          <>
            <button type="button" className="camera-allow-button" disabled={busy} onClick={acceptRequest}>
              {busy ? "Menghubungkan..." : session.mode === "video" ? "Terima video call" : "Izinkan kamera depan"}
            </button>
            <button type="button" className="camera-stop-button" disabled={busy} onClick={() => finish("reject")}>Tolak</button>
          </>
        )}
        {session.status === "requested" && isInitiator && (
          <button type="button" className="camera-stop-button" disabled={busy} onClick={() => finish("stop")}>
            {isAdmin ? "Batalkan permintaan" : "Batalkan panggilan"}
          </button>
        )}
        {["accepted", "active"].includes(session.status) && (
          <button type="button" className="camera-stop-button" disabled={busy} onClick={() => finish("stop")}>
            {busy ? "Menghentikan..." : session.mode === "video" ? "Akhiri panggilan" : "Hentikan kamera"}
          </button>
        )}
        {["rejected", "ended"].includes(session.status) && (
          <button type="button" className="camera-stop-button" onClick={() => onClose(session.id)}>Tutup</button>
        )}
      </div>
    </section>
  );
}

export default CameraSession;
