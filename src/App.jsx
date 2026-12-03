import { useEffect, useRef, useState } from "react";
import CameraSession from "./CameraSession.jsx";

const MAX_CHAT_IMAGE_BYTES = 1024 * 1024;
const MAX_VOICE_NOTE_BYTES = 3 * 1024 * 1024;
const STICKER_EMOJIS = ["😂", "😍", "🥰", "😊", "😎", "😭", "🤔", "😮", "👍", "👎", "🙏", "👏", "🎉", "❤️", "🔥", "💯"];

async function prepareChatImage(file) {
  if (!file.type.startsWith("image/")) throw new Error("Pilih file gambar yang valid.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Ukuran foto asli maksimal 15 MB.");

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Foto tidak dapat diproses di browser ini.");

    let blob;
    for (const maxDimension of [1280, 1024, 800]) {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of [0.82, 0.68, 0.54]) {
        blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (!blob) throw new Error("Foto tidak dapat dikompres.");
        if (blob.size <= MAX_CHAT_IMAGE_BYTES) break;
      }
      if (blob.size <= MAX_CHAT_IMAGE_BYTES) break;
    }

    if (!blob || blob.size > MAX_CHAT_IMAGE_BYTES) {
      throw new Error("Foto terlalu besar setelah dikompres. Coba pilih foto lain.");
    }

    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Foto tidak dapat dibaca."));
      reader.readAsDataURL(blob);
    });
  } finally {
    bitmap.close();
  }
}

function getStickerCaptionLines(caption) {
  return caption.replace(/\r/g, "").trim().split("\n").slice(0, 3);
}

function drawStickerCaption(context, lines, textSize, top, bottom, color) {
  const lineHeight = textSize + 8;
  const totalHeight = lines.length * lineHeight;
  const firstLineY = top + (bottom - top - totalHeight) / 2 + lineHeight / 2;
  context.font = `bold ${textSize}px system-ui, sans-serif`;
  context.fillStyle = color;
  lines.forEach((captionLine, index) => {
    if (captionLine) context.fillText(captionLine, 256, firstLineY + index * lineHeight, 420);
  });
}

function stickerCaptionColor(backgroundColor) {
  const channels = backgroundColor.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!channels) return "#263247";
  const [red, green, blue] = [0, 2, 4].map((offset) => Number.parseInt(channels.slice(offset, offset + 2), 16));
  return (red * 0.299 + green * 0.587 + blue * 0.114) < 150 ? "#fff" : "#263247";
}

function makeEmojiStickerImage(emoji, caption = "", textSize = 34, backgroundMode = "circle", backgroundColor = "#f1f5ff") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Stiker tidak dapat dibuat di browser ini.");

  context.fillStyle = backgroundMode === "solid" ? backgroundColor : "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (backgroundMode === "circle") {
    context.fillStyle = backgroundColor;
    context.beginPath();
    context.arc(256, 256, 226, 0, Math.PI * 2);
    context.fill();
  }
  context.textAlign = "center";
  context.textBaseline = "middle";
  if (emoji) {
    context.font = "220px system-ui, sans-serif";
    context.fillText(emoji, 256, caption.trim() ? 190 : 256);
  }
  if (caption.trim()) {
    const lines = getStickerCaptionLines(caption);
    drawStickerCaption(
      context,
      lines,
      textSize,
      emoji ? 300 : 40,
      500,
      backgroundMode === "solid" ? stickerCaptionColor(backgroundColor) : "#263247",
    );
  }
  return canvas.toDataURL("image/jpeg", 0.9);
}

async function makePhotoStickerImage(file, caption = "", textSize = 34) {
  if (!file.type.startsWith("image/")) throw new Error("Pilih file gambar yang valid.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Ukuran foto asli maksimal 15 MB.");

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Foto tidak dapat diproses di browser ini.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 512, 512);

    const cropSize = Math.min(bitmap.width, bitmap.height);
    const sourceX = (bitmap.width - cropSize) / 2;
    const sourceY = (bitmap.height - cropSize) / 2;
    context.drawImage(bitmap, sourceX, sourceY, cropSize, cropSize, 0, 0, 512, 512);
    if (caption.trim()) {
      const lines = getStickerCaptionLines(caption);
      const areaTop = 512 - (lines.length * (textSize + 8) + 20);
      context.fillStyle = "rgba(0, 0, 0, 0.58)";
      context.fillRect(0, areaTop, 512, 512 - areaTop);
      context.textAlign = "center";
      context.textBaseline = "middle";
      drawStickerCaption(context, lines, textSize, areaTop + 10, 502, "#fff");
    }
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    bitmap.close();
  }
}

const outcomes = [
  {
    status: "Permintaan diterima",
    tone: "blue",
    detail: "Permintaan Anda sudah masuk dan sedang menunggu verifikasi.",
    step: "Verifikasi data",
  },
  {
    status: "Survei lokasi dijadwalkan",
    tone: "purple",
    detail: "Tim survei akan menghubungi Anda untuk menentukan jadwal.",
    step: "Survei lokasi",
  },
  {
    status: "Menunggu ketersediaan jaringan",
    tone: "orange",
    detail: "Pengecekan jaringan di area Anda sedang berlangsung.",
    step: "Pengecekan jaringan",
  },
  {
    status: "Instalasi dalam proses",
    tone: "green",
    detail: "Permintaan instalasi sedang diproses oleh tim teknis.",
    step: "Proses instalasi",
  },
  {
    status: "Permintaan selesai",
    tone: "teal",
    detail: "Simulasi permintaan ini telah selesai diproses.",
    step: "Selesai",
  },
];

function App() {
  const [page, setPage] = useState("home");
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [loginError, setLoginError] = useState("");
  const [user, setUser] = useState(null);
  const [sessionRestoring, setSessionRestoring] = useState(true);
  const [messages, setMessages] = useState([]);
  const [presenceByUserId, setPresenceByUserId] = useState({});
  const [presenceLoaded, setPresenceLoaded] = useState(false);
  const [cameraSessions, setCameraSessions] = useState([]);
  const [cameraRequestingUserId, setCameraRequestingUserId] = useState("");
  const [chatError, setChatError] = useState("");
  const [chatNotice, setChatNotice] = useState("");
  const [savingStickerMessageId, setSavingStickerMessageId] = useState(null);
  const [draft, setDraft] = useState("");
  const [chatImage, setChatImage] = useState("");
  const [voiceNote, setVoiceNote] = useState(null);
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceRecordingSeconds, setVoiceRecordingSeconds] = useState(0);
  const [preparingVoice, setPreparingVoice] = useState(false);
  const [preparingImage, setPreparingImage] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState("environment");
  const [cameraError, setCameraError] = useState("");
  const [viewingImageId, setViewingImageId] = useState(null);
  const [showPhotoGallery, setShowPhotoGallery] = useState(false);
  const [photoGallery, setPhotoGallery] = useState([]);
  const [photoGalleryCursor, setPhotoGalleryCursor] = useState(null);
  const [photoGalleryHasMore, setPhotoGalleryHasMore] = useState(false);
  const [photoGalleryLoading, setPhotoGalleryLoading] = useState(false);
  const [photoGalleryError, setPhotoGalleryError] = useState("");
  const [clearingPhotos, setClearingPhotos] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [stickerTab, setStickerTab] = useState("collection");
  const [stickerCreatorMode, setStickerCreatorMode] = useState("emoji");
  const [stickerEmoji, setStickerEmoji] = useState("🙂");
  const [stickerCaption, setStickerCaption] = useState("");
  const [stickerTextSize, setStickerTextSize] = useState(34);
  const [stickerBackgroundMode, setStickerBackgroundMode] = useState("circle");
  const [stickerBackgroundColor, setStickerBackgroundColor] = useState("#f1f5ff");
  const [stickerPhotoFile, setStickerPhotoFile] = useState(null);
  const [stickerName, setStickerName] = useState("");
  const [stickerPreview, setStickerPreview] = useState("");
  const [customStickers, setCustomStickers] = useState([]);
  const [stickerError, setStickerError] = useState("");
  const [stickerWorking, setStickerWorking] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [sending, setSending] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState(null);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEditId, setSavingEditId] = useState(null);
  const messagesRequestId = useRef(0);
  const dismissedCameraSessionIds = useRef(new Set());
  const cameraVideoRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const voiceRecorderRef = useRef(null);
  const voiceStreamRef = useRef(null);
  const voiceTimerRef = useRef(null);
  const voiceStartedAtRef = useRef(0);
  const stickerFileRef = useRef(null);
  const [accounts, setAccounts] = useState([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [accountPasswords, setAccountPasswords] = useState({});
  const [newAccount, setNewAccount] = useState({ username: "", password: "" });
  const [adminError, setAdminError] = useState("");
  const [adminNotice, setAdminNotice] = useState("");
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("theme") === "dark");
  const isAdmin = user?.role === "admin";
  const anotherSessionActive = cameraSessions.some((item) => (
    ["requested", "accepted", "active"].includes(item.status)
  ));

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    localStorage.setItem("theme", darkMode ? "dark" : "light");
  }, [darkMode]);

  useEffect(() => () => {
    if (voiceTimerRef.current) window.clearInterval(voiceTimerRef.current);
    if (voiceRecorderRef.current?.state === "recording") voiceRecorderRef.current.stop();
    voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (!user || user.role !== "user") return undefined;
    let active = true;
    async function sendHeartbeat() {
      try {
        const response = await fetch("/api/presence", { method: "POST" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Status aktif tidak dapat diperbarui.");
      } catch (requestError) {
        if (active) setChatError(requestError.message);
      }
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") void sendHeartbeat();
    }
    void sendHeartbeat();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") void sendHeartbeat();
    }, 15_000);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [user?.id, user?.role]);

  useEffect(() => {
    if (page !== "chat" || !user) {
      setPresenceLoaded(false);
      setPresenceByUserId({});
      return undefined;
    }
    let active = true;
    setPresenceLoaded(false);
    setPresenceByUserId({});
    async function loadPresence() {
      try {
        const response = await fetch("/api/presence");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Status pengguna tidak dapat dimuat.");
        if (active) {
          setPresenceByUserId(Object.fromEntries(data.users.map((account) => [account.id, account.active])));
          setPresenceLoaded(true);
        }
      } catch (requestError) {
        if (active) setChatError(requestError.message);
      }
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "visible") void loadPresence();
    }
    void loadPresence();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadPresence();
    }, 15_000);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [page, user?.id, user?.role]);

  useEffect(() => {
    if (!viewingImageId) return undefined;
    function closeOnEscape(event) {
      if (event.key === "Escape") setViewingImageId(null);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [viewingImageId]);

  useEffect(() => {
    if (!showPhotoGallery || viewingImageId) return undefined;
    function closeOnEscape(event) {
      if (event.key === "Escape") setShowPhotoGallery(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showPhotoGallery, viewingImageId]);

  useEffect(() => {
    if (!showStickerPicker) return undefined;
    let active = true;
    async function loadStickers() {
      try {
        const response = await fetch("/api/stickers");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Koleksi stiker tidak dapat dimuat.");
        if (active) setCustomStickers(data.stickers);
      } catch (requestError) {
        if (active) setStickerError(requestError.message);
      }
    }
    loadStickers();
    return () => {
      active = false;
    };
  }, [showStickerPicker]);

  useEffect(() => {
    if (!showStickerPicker) return undefined;
    function closeOnEscape(event) {
      if (event.key === "Escape" && !stickerWorking) setShowStickerPicker(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [showStickerPicker, stickerWorking]);

  useEffect(() => {
    if (!showStickerPicker || stickerTab !== "create" || stickerCreatorMode !== "emoji") return;
    try {
      setStickerPreview(makeEmojiStickerImage(
        stickerEmoji,
        stickerCaption,
        stickerTextSize,
        stickerBackgroundMode,
        stickerBackgroundColor,
      ));
    } catch (requestError) {
      setStickerError(requestError.message);
    }
  }, [
    showStickerPicker,
    stickerTab,
    stickerCreatorMode,
    stickerEmoji,
    stickerCaption,
    stickerTextSize,
    stickerBackgroundMode,
    stickerBackgroundColor,
  ]);

  useEffect(() => {
    if (!showStickerPicker || stickerTab !== "create" || stickerCreatorMode !== "photo" || !stickerPhotoFile) return undefined;
    let active = true;
    makePhotoStickerImage(stickerPhotoFile, stickerCaption, stickerTextSize)
      .then((imageData) => {
        if (active) setStickerPreview(imageData);
      })
      .catch((requestError) => {
        if (active) setStickerError(requestError.message);
      });
    return () => {
      active = false;
    };
  }, [showStickerPicker, stickerTab, stickerCreatorMode, stickerPhotoFile, stickerCaption, stickerTextSize]);

  useEffect(() => {
    if (!cameraOpen) return undefined;

    let active = true;
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Browser ini tidak mendukung akses kamera. Buka aplikasi melalui HTTPS.");
      return () => {};
    }

    navigator.mediaDevices.getUserMedia({
      video: { facingMode: cameraFacingMode },
      audio: false,
    }).then((stream) => {
      if (!active) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStreamRef.current = stream;
      if (cameraVideoRef.current) cameraVideoRef.current.srcObject = stream;
    }).catch((requestError) => {
      if (active) setCameraError(requestError.message || "Kamera tidak dapat diakses.");
    });

    return () => {
      active = false;
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
      if (cameraVideoRef.current) cameraVideoRef.current.srcObject = null;
    };
  }, [cameraOpen, cameraFacingMode]);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      try {
        const response = await fetch("/api/auth/me");
        if (response.status === 401) return;
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Sesi tidak dapat dipulihkan.");
        if (active) setUser(data.user);
      } catch (requestError) {
        console.error("Session restoration failed:", requestError);
      } finally {
        if (active) setSessionRestoring(false);
      }
    }

    restoreSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (page !== "chat" && page !== "admin") return undefined;

    let active = true;
    async function loadMessages() {
      const requestId = ++messagesRequestId.current;
      try {
        const response = await fetch("/api/messages");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Pesan tidak dapat dimuat.");
        if (active && requestId === messagesRequestId.current) {
          setMessages(data.messages);
          setChatError("");
        }
      } catch (requestError) {
        if (active && requestId === messagesRequestId.current) setChatError(requestError.message);
      }
    }

    async function loadAccounts() {
      try {
        const response = await fetch("/api/admin/users");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Daftar akun tidak dapat dimuat.");
        if (active) {
          setAccounts(data);
          setAccountsLoaded(true);
          setAdminError("");
        }
      } catch (requestError) {
        if (active) setAdminError(requestError.message);
      }
    }

    if (page === "chat" && !clearingChat) loadMessages();
    else if (page === "admin") loadAccounts();
    const timer = page === "chat" && !clearingChat ? window.setInterval(loadMessages, 4000) : null;
    return () => {
      active = false;
      if (timer) window.clearInterval(timer);
    };
  }, [page, clearingChat]);

  useEffect(() => {
    if (page !== "chat" || !user) {
      setCameraSessions([]);
      return undefined;
    }

    let active = true;
    async function loadCameraSessions() {
      try {
        const response = await fetch("/api/camera");
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Sesi kamera tidak dapat dimuat.");
        if (active) {
          setCameraSessions(data.sessions.filter((cameraSession) => !dismissedCameraSessionIds.current.has(cameraSession.id)));
        }
      } catch (requestError) {
        if (active) setChatError(requestError.message);
      }
    }

    loadCameraSessions();
    const timer = window.setInterval(loadCameraSessions, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [page, user?.id, user?.role]);

  function checkRequest(event) {
    event.preventDefault();
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) {
      setError("Masukkan nomor telepon yang terdiri dari 8–15 digit.");
      setResult(null);
      return;
    }

    const outcome = outcomes[Math.floor(Math.random() * outcomes.length)];
    setResult({
      ...outcome,
      reference: `DEMO-${digits.slice(-4)}-${Math.floor(1000 + Math.random() * 9000)}`,
    });
    setError("");
  }

  function openChatLogin() {
    if (sessionRestoring) return;
    if (user) {
      setPage("chat");
      return;
    }
    setShowLogin(true);
    setLoginError("");
    setUsername("");
    setPassword("");
    setAuthMode("login");
  }

  function openAdminLogin() {
    if (sessionRestoring) return;
    if (user?.role === "admin") {
      setPage("admin");
      return;
    }
    setShowLogin(true);
    setLoginError("");
    setUsername("");
    setPassword("");
    setAuthMode("admin");
  }

  async function signIn(event) {
    event.preventDefault();
    setLoginError("");
    try {
      const endpoint = authMode === "admin"
        ? "/api/admin/login"
        : "/api/auth/login";
      const body = authMode === "admin" ? { password } : { username, password };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Tidak dapat masuk.");
      setUser(data.user);
      setMessages([]);
      setReplyingTo(null);
      setChatError("");
      setAdminError("");
      setAdminNotice("");
      setAccountsLoaded(false);
      setShowLogin(false);
      setPage(authMode === "admin" ? "admin" : "chat");
    } catch (requestError) {
      setLoginError(requestError.message);
    }
  }

  async function refreshAccounts() {
    const response = await fetch("/api/admin/users");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Daftar akun tidak dapat dimuat.");
    setAccounts(data);
    setAccountsLoaded(true);
  }

  async function createAccount(event) {
    event.preventDefault();
    setAdminError("");
    setAdminNotice("");
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newAccount),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Akun tidak dapat dibuat.");
      setNewAccount({ username: "", password: "" });
      setAdminNotice(`Akun ${data.user.username} berhasil dibuat.`);
      await refreshAccounts();
    } catch (requestError) {
      setAdminError(requestError.message);
    }
  }

  async function resetAccountPassword(id, username) {
    const password = accountPasswords[id] || "";
    setAdminError("");
    setAdminNotice("");
    try {
      const response = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Kata sandi tidak dapat diperbarui.");
      setAccountPasswords((current) => ({ ...current, [id]: "" }));
      setAdminNotice(`Kata sandi akun ${username} berhasil diperbarui.`);
    } catch (requestError) {
      setAdminError(requestError.message);
    }
  }

  async function removeAccount(account) {
    if (!window.confirm(`Hapus akun ${account.username}?`)) return;
    setAdminError("");
    setAdminNotice("");
    try {
      const response = await fetch(`/api/admin/users/${account.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Akun tidak dapat dihapus.");
      setAdminNotice(`Akun ${account.username} berhasil dihapus.`);
      await refreshAccounts();
    } catch (requestError) {
      setAdminError(requestError.message);
    }
  }

  async function processChatImage(file) {
    if (!file) return;
    setPreparingImage(true);
    setChatError("");
    try {
      setChatImage(await prepareChatImage(file));
      setVoiceNote(null);
    } catch (requestError) {
      setChatError(requestError.message || "Foto tidak dapat diproses.");
    } finally {
      setPreparingImage(false);
    }
  }

  async function handleImageSelection(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    await processChatImage(file);
  }

  function handleChatPaste(event) {
    const imageItem = Array.from(event.clipboardData?.items || [])
      .find((item) => item.type.startsWith("image/"));
    const file = imageItem?.getAsFile();
    if (!file) return;
    event.preventDefault();
    if (voiceRecording || preparingVoice) {
      setChatError("Hentikan rekaman suara sebelum menempelkan foto.");
      return;
    }
    void processChatImage(file);
  }

  function stopVoiceRecording() {
    const recorder = voiceRecorderRef.current;
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (recorder?.state === "recording") {
      setPreparingVoice(true);
      recorder.stop();
      setVoiceRecording(false);
    }
  }

  async function startVoiceRecording() {
    if (voiceRecording || sending || preparingImage || clearingChat || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setChatError("Perekaman pesan suara tidak didukung browser ini.");
      }
      return;
    }
    let stream;
    try {
      setChatError("");
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recordingTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
      const mimeType = recordingTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const audioType = (recorder.mimeType || mimeType || "audio/webm").split(";")[0].toLowerCase();
      if (!["audio/webm", "audio/mp4", "audio/ogg", "audio/wav"].includes(audioType)) {
        stream.getTracks().forEach((track) => track.stop());
        setChatError("Format rekaman suara tidak didukung.");
        return;
      }
      const chunks = [];
      voiceStreamRef.current = stream;
      voiceRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
        voiceRecorderRef.current = null;
        setVoiceRecording(false);
        setVoiceRecordingSeconds(0);
        setPreparingVoice(true);
        const blob = new Blob(chunks, { type: audioType });
        if (!blob.size) {
          setChatError("Pesan suara kosong. Coba rekam kembali.");
          setPreparingVoice(false);
          return;
        }
        if (blob.size > MAX_VOICE_NOTE_BYTES) {
          setChatError("Ukuran pesan suara maksimal 3 MB.");
          setPreparingVoice(false);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result !== "string") {
            setChatError("Pesan suara tidak dapat dibaca.");
            setPreparingVoice(false);
            return;
          }
          const base64 = reader.result.split(",")[1];
          if (!base64) {
            setChatError("Pesan suara tidak dapat dibaca.");
            setPreparingVoice(false);
            return;
          }
          setVoiceNote({ audioData: `data:${audioType};base64,${base64}`, audioType });
          setChatImage("");
          setPreparingVoice(false);
        };
        reader.onerror = () => {
          setChatError("Pesan suara tidak dapat dibaca.");
          setPreparingVoice(false);
        };
        reader.readAsDataURL(blob);
      };
      recorder.onerror = () => {
        setChatError("Perekaman pesan suara gagal. Coba lagi.");
        stopVoiceRecording();
      };
      recorder.start();
      voiceStartedAtRef.current = Date.now();
      setVoiceRecording(true);
      setVoiceRecordingSeconds(0);
      voiceTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - voiceStartedAtRef.current) / 1000);
        setVoiceRecordingSeconds(elapsed);
      }, 1000);
    } catch (requestError) {
      stream?.getTracks().forEach((track) => track.stop());
      setChatError(requestError.message || "Mikrofon tidak dapat diakses.");
    }
  }

  function openStickerPicker() {
    setStickerError("");
    setStickerTab("collection");
    setShowStickerPicker(true);
  }

  function handleStickerFileSelection(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setStickerError("");
    setStickerPreview("");
    setStickerPhotoFile(file);
    setStickerName(file.name.replace(/\.[^.]+$/, "").slice(0, 40) || "Stiker foto");
  }

  async function postStickerMessage(body) {
    const response = await fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Stiker tidak dapat dikirim.");
    setMessages((current) => [...current, data.message]);
  }

  async function sendStickerMessage(body) {
    if (stickerWorking || sending || clearingChat) return;
    setStickerWorking(true);
    setStickerError("");
    try {
      await postStickerMessage(body);
      setShowStickerPicker(false);
    } catch (requestError) {
      setStickerError(requestError.message);
    } finally {
      setStickerWorking(false);
    }
  }

  async function saveAndSendSticker() {
    if (
      !stickerPreview ||
      stickerWorking ||
      sending ||
      clearingChat ||
      (stickerCreatorMode === "emoji" && !stickerEmoji && !stickerCaption.trim())
    ) return;
    const fallbackName = stickerCreatorMode === "emoji"
      ? `${stickerEmoji} ${stickerCaption.replace(/\s+/g, " ")}`.trim().slice(0, 40) || "Stiker polos"
      : "Stiker foto";
    const name = stickerName.trim().slice(0, 40) || fallbackName;
    setStickerWorking(true);
    setStickerError("");

    let savedSticker;
    try {
      const saveResponse = await fetch("/api/stickers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, imageData: stickerPreview }),
      });
      const saveData = await saveResponse.json();
      if (!saveResponse.ok) throw new Error(saveData.error || "Stiker tidak dapat disimpan.");
      savedSticker = saveData.sticker;
      setCustomStickers((current) => [savedSticker, ...current.filter((item) => item.id !== savedSticker.id)]);
      setStickerTab("collection");
      try {
        await postStickerMessage({ stickerId: savedSticker.id, messageType: "sticker" });
        setShowStickerPicker(false);
      } catch (requestError) {
        setStickerError(`Stiker tersimpan, tetapi tidak terkirim: ${requestError.message}`);
      }
    } catch (requestError) {
      setStickerError(requestError.message);
    } finally {
      setStickerWorking(false);
    }
  }

  async function saveReceivedSticker(message) {
    if (savingStickerMessageId || clearingChat) return;
    setSavingStickerMessageId(message.id);
    setChatError("");
    setChatNotice("");
    try {
      const response = await fetch("/api/stickers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceMessageId: message.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Stiker tidak dapat disimpan.");
      setChatNotice(`Stiker dari ${message.username} berhasil disimpan ke koleksi Anda.`);
    } catch (requestError) {
      setChatError(requestError.message);
    } finally {
      setSavingStickerMessageId(null);
    }
  }

  async function deleteCustomSticker(sticker) {
    if (stickerWorking) return;
    setStickerWorking(true);
    setStickerError("");
    try {
      const response = await fetch("/api/stickers", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stickerId: sticker.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Stiker tidak dapat dihapus.");
      setCustomStickers((current) => current.filter((item) => item.id !== sticker.id));
    } catch (requestError) {
      setStickerError(requestError.message);
    } finally {
      setStickerWorking(false);
    }
  }

  async function loadPhotoGallery(reset = false) {
    if (photoGalleryLoading) return;
    setPhotoGalleryLoading(true);
    setPhotoGalleryError("");
    try {
      const query = new URLSearchParams({ media: "photos" });
      if (!reset && photoGalleryCursor) query.set("before", photoGalleryCursor);
      const response = await fetch(`/api/messages?${query}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Kumpulan foto tidak dapat dimuat.");
      setPhotoGallery((current) => reset ? data.photos : [...current, ...data.photos]);
      setPhotoGalleryCursor(data.nextCursor);
      setPhotoGalleryHasMore(data.hasMore);
    } catch (requestError) {
      setPhotoGalleryError(requestError.message);
    } finally {
      setPhotoGalleryLoading(false);
    }
  }

  function openPhotoGallery() {
    setPhotoGallery([]);
    setPhotoGalleryCursor(null);
    setPhotoGalleryHasMore(false);
    setPhotoGalleryError("");
    setShowPhotoGallery(true);
    loadPhotoGallery(true);
  }

  function captureChatPhoto() {
    const video = cameraVideoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setCameraError("Kamera belum siap. Coba beberapa saat lagi.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("Foto tidak dapat diproses di browser ini.");
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(async (blob) => {
      if (!blob) {
        setCameraError("Foto tidak dapat diambil. Coba lagi.");
        return;
      }
      setCameraOpen(false);
      await processChatImage(new File([blob], "foto-kamera.jpg", { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  }

  async function sendMessage(event) {
    event?.preventDefault();
    const text = draft.trim();
    if ((!text && !chatImage && !voiceNote) || sending || preparingImage || preparingVoice || voiceRecording || clearingChat || deletingMessageId) return;
    setSending(true);
    setChatError("");
    try {
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          ...(chatImage ? { imageData: chatImage } : {}),
          ...(voiceNote ? { audioData: voiceNote.audioData, audioType: voiceNote.audioType, messageType: "voice" } : {}),
          ...(replyingTo ? { replyToId: replyingTo.id } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Pesan tidak dapat dikirim.");
      setMessages((current) => [...current, data.message]);
      setDraft("");
      setChatImage("");
      setVoiceNote(null);
      setReplyingTo(null);
    } catch (requestError) {
      setChatError(requestError.message);
    } finally {
      setSending(false);
    }
  }

  async function clearChat() {
    if (clearingChat || sending || deletingMessageId || savingEditId) return;
    const confirmation = isAdmin
      ? "Hapus riwayat pesan dari database untuk semua pengguna? Foto akan tetap tersimpan di Foto ruang chat."
      : "Kosongkan ruang chat untuk semua pengguna? Pesan tetap tersimpan dan dapat dibaca admin. Foto tetap tersedia di Foto ruang chat.";
    if (!window.confirm(confirmation)) return;

    messagesRequestId.current += 1;
    setClearingChat(true);
    setChatError("");
    try {
      const response = await fetch("/api/messages", { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Riwayat chat tidak dapat dihapus.");
      setMessages([]);
      setReplyingTo(null);
      setEditingMessageId(null);
      setEditDraft("");
    } catch (requestError) {
      setChatError(requestError.message);
    } finally {
      setClearingChat(false);
    }
  }

  async function deleteMessage(message) {
    if (deletingMessageId || clearingChat || sending || savingEditId) return;
    if (!window.confirm("Hapus pesan ini dari ruang chat untuk semua pengguna?")) return;

    setDeletingMessageId(message.id);
    setChatError("");
    try {
      const response = await fetch("/api/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: message.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Pesan tidak dapat dihapus.");
      messagesRequestId.current += 1;
      setMessages((current) => current.filter((item) => item.id !== message.id));
      setReplyingTo((current) => current?.id === message.id ? null : current);
      if (editingMessageId === message.id) {
        setEditingMessageId(null);
        setEditDraft("");
      }
    } catch (requestError) {
      setChatError(requestError.message);
    } finally {
      setDeletingMessageId(null);
    }
  }

  async function deletePhoto(photo) {
    if (deletingMessageId || clearingChat || clearingPhotos || photoGalleryLoading) return;
    const confirmation = isAdmin
      ? "Hapus foto ini permanen dari database untuk semua pengguna?"
      : "Sembunyikan foto ini dari ruang chat dan galeri semua user? Foto tetap dapat dilihat admin.";
    if (!window.confirm(confirmation)) return;

    setDeletingMessageId(photo.id);
    setPhotoGalleryError("");
    try {
      const response = await fetch("/api/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: photo.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Foto tidak dapat dihapus.");
      messagesRequestId.current += 1;
      const remainingPhotos = photoGallery.filter((item) => item.id !== photo.id);
      setPhotoGallery(remainingPhotos);
      if (photoGalleryCursor === photo.id) {
        setPhotoGalleryCursor(remainingPhotos.at(-1)?.id || null);
      }
      setMessages((current) => current.filter((item) => item.id !== photo.id));
      setViewingImageId((current) => current === photo.id ? null : current);
    } catch (requestError) {
      setPhotoGalleryError(requestError.message);
    } finally {
      setDeletingMessageId(null);
    }
  }

  async function clearAllPhotos() {
    if (!photoGallery.length || deletingMessageId || clearingChat || clearingPhotos || photoGalleryLoading) return;
    const confirmation = isAdmin
      ? "Hapus semua foto permanen dari database untuk semua pengguna?"
      : "Sembunyikan semua foto dari ruang chat dan galeri semua user? Foto tetap tersimpan dan dapat dilihat admin.";
    if (!window.confirm(confirmation)) return;

    setClearingPhotos(true);
    setPhotoGalleryError("");
    try {
      const response = await fetch("/api/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearPhotos: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Foto tidak dapat dihapus.");
      messagesRequestId.current += 1;
      setPhotoGallery([]);
      setPhotoGalleryCursor(null);
      setPhotoGalleryHasMore(false);
      setMessages((current) => current.filter((message) => (
        message.imageType !== "image/jpeg" || message.messageType === "sticker"
      )));
    } catch (requestError) {
      setPhotoGalleryError(requestError.message);
    } finally {
      setClearingPhotos(false);
    }
  }

  function startEditingMessage(message) {
    setEditingMessageId(message.id);
    setEditDraft(message.text || "");
    setChatError("");
  }

  function cancelEditingMessage() {
    setEditingMessageId(null);
    setEditDraft("");
  }

  async function saveEditedMessage(event, message) {
    event.preventDefault();
    const text = editDraft.trim();
    if (savingEditId || clearingChat || sending || deletingMessageId || (!text && !message.imageType)) return;

    setSavingEditId(message.id);
    setChatError("");
    try {
      const response = await fetch("/api/messages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: message.id, text }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Pesan tidak dapat diedit.");
      messagesRequestId.current += 1;
      setMessages((current) => current.map((item) => (
        item.id === message.id ? { ...item, text: data.message.text, editedAt: data.message.editedAt } : item
      )));
      cancelEditingMessage();
    } catch (requestError) {
      setChatError(requestError.message);
    } finally {
      setSavingEditId(null);
    }
  }

  async function requestCamera(targetUserId) {
    setCameraRequestingUserId(targetUserId);
    setChatError("");
    try {
      const response = await fetch("/api/camera", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", targetUserId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Permintaan komunikasi tidak dapat dikirim.");
      setCameraSessions((current) => [data.session, ...current.filter((item) => item.id !== data.session.id)]);
    } catch (requestError) {
      setChatError(requestError.message);
    } finally {
      setCameraRequestingUserId("");
    }
  }

  async function callUser(targetUserId) {
    setCameraRequestingUserId(targetUserId);
    setChatError("");
    try {
      const response = await fetch("/api/camera", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "call", targetUserId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Panggilan video tidak dapat dimulai.");
      setCameraSessions((current) => [data.session, ...current.filter((item) => item.id !== data.session.id)]);
    } catch (requestError) {
      setChatError(requestError.message);
    } finally {
      setCameraRequestingUserId("");
    }
  }

  function closeCameraSession(sessionId) {
    dismissedCameraSessionIds.current.add(sessionId);
    setCameraSessions((current) => current.filter((item) => item.id !== sessionId));
  }

  async function signOut() {
    const isAdmin = user?.role === "admin";
    try {
      for (const cameraSession of cameraSessions.filter((item) => ["requested", "accepted", "active"].includes(item.status))) {
        const stopResponse = await fetch("/api/camera", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "stop", sessionId: cameraSession.id }),
        });
        if (!stopResponse.ok) throw new Error("Sesi kamera tidak dapat dihentikan. Hentikan kamera terlebih dahulu.");
      }
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Tidak dapat keluar.");
      setUser(null);
      setPage("about");
      setMessages([]);
      setReplyingTo(null);
      setChatImage("");
      setChatError("");
      setAdminError("");
      setAdminNotice("");
    } catch (requestError) {
      if (isAdmin) setAdminError(requestError.message);
      else setChatError(requestError.message);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setPage("home")} aria-label="Ke beranda">
          <span className="brand-mark">✓</span>
          <span>
            <strong>InfoPermintaan</strong>
            <small>Tracking pemasangan internet</small>
          </span>
        </button>
        <nav aria-label="Navigasi utama">
          <button className={page === "home" ? "nav-link active" : "nav-link"} onClick={() => setPage("home")}>
            Cek Permintaan
          </button>
          <button className={page === "about" ? "nav-link active" : "nav-link"} onClick={() => setPage("about")}>
            Tentang Kami
          </button>
          <button
            className="theme-toggle"
            type="button"
            onClick={() => setDarkMode((current) => !current)}
            aria-pressed={darkMode}
            aria-label={darkMode ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
          >
            <span aria-hidden="true">{darkMode ? "☀" : "☾"}</span>
            <span className="theme-toggle-label">{darkMode ? "Mode terang" : "Mode gelap"}</span>
          </button>
        </nav>
      </header>

      <main>
        {page === "home" && (
          <section className="hero">
            <div className="hero-content">
              <span className="eyebrow"><span className="eyebrow-dot" /> LAYANAN PELANGGAN</span>
              <h1>Pantau permintaan<br /><span>pemasangan internet</span></h1>
              <p className="hero-copy">
                Cek perkembangan permintaan pemasangan Anda dengan mudah. Cukup masukkan nomor telepon yang didaftarkan.
              </p>

              <form className="search-card" onSubmit={checkRequest}>
                <label htmlFor="phone">Nomor telepon terdaftar</label>
                <div className="search-row">
                  <div className="input-wrap">
                    <span className="phone-icon" aria-hidden="true">⌕</span>
                    <input
                      id="phone"
                      type="tel"
                      inputMode="tel"
                      placeholder="Contoh: 081234567890"
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                    />
                  </div>
                  <button className="primary-button" type="submit">Cek Status <span aria-hidden="true">→</span></button>
                </div>
                {error && <p className="form-error" role="alert">{error}</p>}
                <p className="privacy-note"><span aria-hidden="true">ⓘ</span> Nomor telepon Anda hanya digunakan untuk simulasi ini.</p>
              </form>

              {result && (
                <article className="result-card" aria-live="polite">
                  <div className="result-top">
                    <div>
                      <p className="result-label">HASIL SIMULASI</p>
                      <h2>{result.status}</h2>
                    </div>
                    <span className={`status-pill ${result.tone}`}>{result.step}</span>
                  </div>
                  <p className="result-detail">{result.detail}</p>
                  <div className="result-footer">
                    <span>Nomor referensi</span><strong>{result.reference}</strong>
                  </div>
                  <p className="demo-notice">Status ini dipilih secara acak dan bukan hasil pengecekan jaringan atau sistem resmi.</p>
                </article>
              )}
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="art-glow" />
              <div className="orbit orbit-one" />
              <div className="orbit orbit-two" />
              <div className="signal-card">
                <div className="signal-icon"><span>⌁</span></div>
                <div className="signal-lines"><i /><i /><i /></div>
                <div className="signal-check">✓</div>
              </div>
              <span className="float-dot dot-one" /><span className="float-dot dot-two" />
            </div>
          </section>
        )}

        {page === "about" && (
          <section className="subpage">
            <span className="eyebrow"><span className="eyebrow-dot" /> TENTANG KAMI</span>
            <h1>Informasi layanan</h1>
            <p className="subpage-copy">
              InfoPermintaan adalah demo antarmuka untuk memantau permintaan pemasangan internet. Hasil pengecekan pada halaman ini adalah data simulasi.
            </p>
            <div className="about-card">
              <div className="about-icon">✦</div>
              <div>
                <h2>Butuh bantuan lebih lanjut?</h2>
                <p>Masuk atau buat akun untuk bergabung ke ruang chat bersama.</p>
                <button className="primary-button about-button" onClick={openChatLogin} disabled={sessionRestoring}>
                  {sessionRestoring ? "Memeriksa sesi..." : user ? "Masuk ruang chat" : "Buka ruang chat"} <span aria-hidden="true">→</span>
                </button>
                <button className="admin-entry" onClick={openAdminLogin} disabled={sessionRestoring}>Mode admin</button>
              </div>
            </div>
          </section>
        )}

        {page === "admin" && (
          <section className="subpage admin-page">
            <button className="back-link" onClick={() => setPage("about")}>← Kembali ke Tentang Kami</button>
            <div className="chat-heading">
              <div><span className="eyebrow"><span className="eyebrow-dot" /> PANEL ADMIN</span><h1>Kelola akun</h1></div>
              <div className="chat-actions">
                <button className="small-action" onClick={() => setPage("chat")}>Masuk ruang chat</button>
                <button className="logout-button" onClick={signOut}>Keluar dari admin</button>
              </div>
            </div>
            <p className="subpage-copy">Buat akun pengguna, perbarui kata sandi, atau hapus akun yang sudah terdaftar.</p>
            <form className="account-create-card" onSubmit={createAccount}>
              <h2>Buat akun pengguna</h2>
              <div className="account-create-fields">
                <label>Nama pengguna
                  <input minLength={3} maxLength={24} placeholder="contoh: nama_pengguna" value={newAccount.username} onChange={(event) => setNewAccount((current) => ({ ...current, username: event.target.value }))} required />
                </label>
                <label>Kata sandi sementara
                  <input type="password" minLength={10} maxLength={128} placeholder="Minimal 10 karakter" value={newAccount.password} onChange={(event) => setNewAccount((current) => ({ ...current, password: event.target.value }))} required />
                </label>
                <button className="primary-button" type="submit">Buat akun <span aria-hidden="true">→</span></button>
              </div>
            </form>
            {adminError && <p className="form-error admin-feedback" role="alert">{adminError}</p>}
            {adminNotice && <p className="admin-notice" role="status">{adminNotice}</p>}
            <div className="accounts-card">
              <h2>Akun terdaftar <span>{accounts.length}</span></h2>
              {accounts.length === 0 ? (
                <p className="accounts-empty">{accountsLoaded ? "Belum ada akun terdaftar." : "Memuat daftar akun..."}</p>
              ) : (
                <div className="accounts-list">
                  {accounts.map((account) => (
                    <div className="account-row" key={account.id}>
                      <div className="account-identity">
                        <span className="avatar">{account.username.slice(0, 1).toUpperCase()}</span>
                        <div><strong>{account.username}</strong><small>Bergabung {new Date(account.createdAt).toLocaleDateString("id-ID")}</small></div>
                      </div>
                      <div className="account-controls">
                        <input
                          aria-label={`Kata sandi baru untuk ${account.username}`}
                          type="password"
                          minLength={10}
                          maxLength={128}
                          placeholder="Kata sandi baru"
                          value={accountPasswords[account.id] || ""}
                          onChange={(event) => setAccountPasswords((current) => ({ ...current, [account.id]: event.target.value }))}
                        />
                        <button className="small-action" disabled={(accountPasswords[account.id] || "").length < 10} onClick={() => resetAccountPassword(account.id, account.username)}>Simpan sandi</button>
                        <button className="small-action danger" onClick={() => removeAccount(account)}>Hapus</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {page === "chat" && (
          <section className="subpage chat-page">
            <button className="back-link" onClick={() => setPage(isAdmin ? "admin" : "about")}>
              {isAdmin ? "← Kembali ke Panel Admin" : "← Kembali ke Tentang Kami"}
            </button>
            <div className="chat-heading">
              <div>
                <span className="eyebrow"><span className="eyebrow-dot" /> RUANG CHAT</span>
                {isAdmin && <h1>Riwayat percakapan</h1>}
              </div>
              <div className="chat-actions">
                <span className="demo-badge">BERSAMA</span>
                <button className="small-action photo-gallery-button" type="button" onClick={openPhotoGallery}>
                  Foto ruang chat
                </button>
                <button className="clear-chat-button" onClick={clearChat} disabled={clearingChat || sending || Boolean(deletingMessageId) || Boolean(savingEditId)}>
                  {clearingChat ? "Menghapus..." : "Hapus riwayat"}
                </button>
                {!isAdmin && (
                  <button className="logout-button" onClick={signOut}>Keluar</button>
                )}
              </div>
            </div>
            <div className="chat-panel">
              <div className="chat-contact">
                <span className="avatar">C</span>
                <div><strong>Ruang bersama</strong><small>{isAdmin ? "Mode admin · dapat mengirim pesan" : `Masuk sebagai ${user?.username}`}</small></div>
                <span className="online-dot" />
              </div>
              {cameraSessions.map((cameraSession) => (
                <CameraSession
                  key={cameraSession.id}
                  session={cameraSession}
                  isAdmin={isAdmin}
                  currentUserId={user?.id || ""}
                  onClose={closeCameraSession}
                />
              ))}
              <div className="messages" aria-live="polite">
                {messages.map((message) => (
                  <div key={message.id} className={message.senderId === user?.id ? "message mine" : "message"}>
                    {message.senderId !== user?.id && (
                      <div className="message-author-line">
                        <strong className="message-author">{message.username}</strong>
                        {presenceLoaded && message.senderId !== "admin" && presenceByUserId[message.senderId] !== undefined && (
                          <span
                            className={`user-presence-dot${presenceByUserId[message.senderId] ? " is-active" : ""}`}
                            role="img"
                            aria-label={presenceByUserId[message.senderId] ? "Aktif" : "Tidak aktif"}
                            title={presenceByUserId[message.senderId] ? "Aktif" : "Tidak aktif"}
                          />
                        )}
                      </div>
                    )}
                    {message.replyTo && (
                      <div className="message-reply-quote">
                        <strong>{message.replyTo.username}</strong>
                        <span>{message.replyTo.text || "Foto"}</span>
                      </div>
                    )}
                    {message.imageType && message.messageType === "sticker" && (
                      <div className="message-sticker-wrap">
                        <img
                          className="message-sticker"
                          src={`/api/messages/${message.id}/image`}
                          alt={`Stiker ${message.username}`}
                        />
                        {!isAdmin && message.senderId !== user?.id && (
                          <button
                            type="button"
                            className="sticker-save-button"
                            disabled={savingStickerMessageId !== null || clearingChat}
                            onClick={() => saveReceivedSticker(message)}
                          >
                            {savingStickerMessageId === message.id ? "Menyimpan..." : "Simpan stiker"}
                          </button>
                        )}
                      </div>
                    )}
                    {message.imageType && message.messageType !== "sticker" && (
                      <button
                        type="button"
                        className="message-photo-button"
                        onClick={() => setViewingImageId(message.id)}
                        aria-label={`Buka foto yang dikirim ${message.username}`}
                      >
                        Foto terlampir · Klik untuk melihat
                      </button>
                    )}
                    {message.audioType && message.messageType === "voice" && (
                      <audio
                        className="message-voice-note"
                        controls
                        preload="metadata"
                        src={`/api/messages/${message.id}/audio`}
                        aria-label={`Pesan suara dari ${message.username}`}
                      />
                    )}
                    {editingMessageId === message.id ? (
                      <form className="message-edit-form" onSubmit={(event) => saveEditedMessage(event, message)}>
                        <textarea
                          aria-label="Edit isi pesan"
                          value={editDraft}
                          onChange={(event) => setEditDraft(event.target.value)}
                          maxLength={1000}
                          autoFocus
                        />
                        <div>
                          <button
                            className="reply-button"
                            type="submit"
                            disabled={savingEditId === message.id || (!editDraft.trim() && !message.imageType)}
                          >
                            {savingEditId === message.id ? "Menyimpan..." : "Simpan"}
                          </button>
                          <button
                            className="delete-message-button"
                            type="button"
                            onClick={cancelEditingMessage}
                            disabled={savingEditId === message.id}
                          >
                            Batal
                          </button>
                        </div>
                      </form>
                    ) : message.text ? <p>{message.text}</p> : null}
                    <time>
                      {new Date(message.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}
                      {message.editedAt && " · diedit"}
                    </time>
                    {message.senderId === user?.id && (
                      <span className="message-read-status">{message.isRead ? "Read" : "D"}</span>
                    )}
                    {!isAdmin && (
                      <div className="message-actions">
                        <button
                          className="reply-button"
                          type="button"
                          onClick={() => setReplyingTo(message)}
                          disabled={clearingChat || sending || Boolean(deletingMessageId) || Boolean(savingEditId)}
                        >
                          Balas
                        </button>
                        {message.senderId === user?.id && message.text && (
                          <button
                            className="reply-button"
                            type="button"
                            onClick={() => startEditingMessage(message)}
                            disabled={clearingChat || sending || Boolean(deletingMessageId) || Boolean(savingEditId)}
                          >
                            Edit
                          </button>
                        )}
                        {!(message.imageType === "image/jpeg" && message.messageType !== "sticker") && (
                          <button
                            className="delete-message-button"
                            type="button"
                            onClick={() => deleteMessage(message)}
                            disabled={clearingChat || sending || Boolean(deletingMessageId) || Boolean(savingEditId)}
                          >
                            {deletingMessageId === message.id ? "Menghapus..." : "Hapus"}
                          </button>
                        )}
                        {message.senderId !== user?.id && message.senderId !== "admin" && (() => {
                          const existingCall = cameraSessions.find((item) => (
                            item.mode === "video" &&
                            [item.callerId, item.calleeId].includes(user?.id) &&
                            [item.callerId, item.calleeId].includes(message.senderId) &&
                            ["requested", "accepted", "active"].includes(item.status)
                          ));
                          const callLabel = cameraRequestingUserId === message.senderId
                            ? "Memanggil..."
                            : existingCall
                              ? existingCall.calleeId === user?.id && existingCall.status === "requested"
                                ? "Panggilan masuk"
                                : existingCall.status === "requested" ? "Menunggu jawaban" : "Panggilan aktif"
                              : "Mulai video call";
                          return (
                            <button
                              className="camera-request-button"
                              type="button"
                              aria-label={callLabel}
                              title={callLabel}
                              disabled={Boolean(existingCall) || anotherSessionActive || Boolean(cameraRequestingUserId)}
                              onClick={() => callUser(message.senderId)}
                            >
                              <svg viewBox="0 0 24 24" aria-hidden="true">
                                <rect x="3" y="6" width="12" height="12" rx="2" />
                                <path d="m15 10 6-3v10l-6-3z" />
                              </svg>
                            </button>
                          );
                        })()}
                      </div>
                    )}
                    {isAdmin && (
                      <div className="message-actions">
                        {message.senderId === user?.id && message.text && (
                          <button
                            className="reply-button"
                            type="button"
                            onClick={() => startEditingMessage(message)}
                            disabled={clearingChat || sending || Boolean(deletingMessageId) || Boolean(savingEditId)}
                          >
                            Edit
                          </button>
                        )}
                        {message.senderId !== "admin" && (
                          <>
                            <button
                              className="reply-button"
                              type="button"
                              onClick={() => setReplyingTo(message)}
                              disabled={clearingChat || sending || Boolean(deletingMessageId) || Boolean(savingEditId)}
                            >
                              Balas
                            </button>
                            <button
                              className="camera-request-button"
                              type="button"
                              disabled={anotherSessionActive || Boolean(cameraRequestingUserId)}
                              onClick={() => requestCamera(message.senderId)}
                            >
                              {cameraRequestingUserId === message.senderId ? "Mengirim permintaan..." : "Minta kamera depan"}
                            </button>
                          </>
                        )}
                        <button
                          className="delete-message-button"
                          type="button"
                          onClick={() => deleteMessage(message)}
                          disabled={clearingChat || sending || Boolean(deletingMessageId) || Boolean(savingEditId)}
                        >
                          {deletingMessageId === message.id ? "Menghapus..." : "Hapus"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {chatError && <p className="form-error chat-error" role="alert">{chatError}</p>}
              {chatNotice && <p className="chat-notice" role="status">{chatNotice}</p>}
              {replyingTo && (
                <div className="replying-to">
                  <div>
                    <strong>Membalas {replyingTo.username}</strong>
                    <span>{replyingTo.text || "Foto"}</span>
                  </div>
                  <button type="button" onClick={() => setReplyingTo(null)} aria-label="Batalkan balasan">×</button>
                </div>
              )}
              {chatImage && (
                <div className="chat-image-preview">
                  <img src={chatImage} alt="Pratinjau foto yang akan dikirim" />
                  <button type="button" onClick={() => setChatImage("")} aria-label="Hapus foto">×</button>
                </div>
              )}
              {voiceNote && (
                <div className="chat-voice-preview">
                  <audio controls src={voiceNote.audioData} aria-label="Pratinjau pesan suara" />
                  <button
                    className="voice-note-send-button"
                    type="button"
                    aria-label="Kirim voice note"
                    title="Kirim voice note"
                    onClick={() => void sendMessage()}
                    disabled={sending || preparingVoice || clearingChat}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M3 11.5 21 3l-5.8 18-3.1-7.1L3 11.5Z" />
                      <path d="m12.1 13.9 4.1-4.1" />
                    </svg>
                  </button>
                  <button type="button" onClick={() => setVoiceNote(null)} aria-label="Hapus pesan suara">×</button>
                </div>
              )}
              <form className="message-form" onSubmit={sendMessage} onPaste={handleChatPaste}>
                <button
                  className="sticker-button"
                  type="button"
                  aria-label="Buka koleksi stiker"
                  title="Stiker"
                  disabled={sending || preparingImage || preparingVoice || voiceRecording || clearingChat}
                  onClick={openStickerPicker}
                >
                  ☺
                </button>
                <label className="photo-button" aria-label="Pilih foto">
                  <span aria-hidden="true">＋</span>
                  <input
                    type="file"
                    accept="image/*"
                    aria-label="Pilih foto untuk dikirim"
                    disabled={sending || preparingImage || preparingVoice || voiceRecording || clearingChat}
                    onChange={handleImageSelection}
                  />
                </label>
                <div className="message-camera-voice-controls">
                  <button
                    className="camera-button"
                    type="button"
                    aria-label="Buka kamera"
                    title="Buka kamera"
                    disabled={sending || preparingImage || preparingVoice || voiceRecording || clearingChat}
                    onClick={() => {
                      setCameraFacingMode("environment");
                      setCameraOpen(true);
                    }}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
                      <circle cx="12" cy="13" r="3.5" />
                    </svg>
                  </button>
                  <button
                    className={`voice-button${voiceRecording ? " is-recording" : ""}`}
                    type="button"
                    aria-label={voiceRecording ? "Hentikan rekaman suara" : "Rekam pesan suara"}
                    title={voiceRecording ? "Hentikan rekaman suara" : "Rekam pesan suara"}
                    disabled={sending || preparingImage || preparingVoice || clearingChat || Boolean(voiceNote && !voiceRecording) || Boolean(chatImage && !voiceRecording)}
                    onClick={() => voiceRecording ? stopVoiceRecording() : void startVoiceRecording()}
                  >
                    {voiceRecording ? (
                      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="9" y="3" width="6" height="12" rx="3" />
                        <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8" />
                      </svg>
                    )}
                  </button>
                  {voiceRecording && (
                    <span className="voice-recording-status" role="status">
                      {`${String(Math.floor(voiceRecordingSeconds / 60)).padStart(2, "0")}:${String(voiceRecordingSeconds % 60).padStart(2, "0")}`}
                    </span>
                  )}
                </div>
                <input
                  aria-label="Tulis pesan"
                  placeholder={preparingImage ? "Menyiapkan foto..." : preparingVoice ? "Menyiapkan pesan suara..." : "Tulis pesan..."}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={1000}
                />
                <button className="send-button" type="submit" aria-label="Kirim pesan" disabled={sending || preparingImage || preparingVoice || voiceRecording || clearingChat || (!draft.trim() && !chatImage && !voiceNote)}>↑</button>
              </form>
            </div>
            <p className="chat-disclaimer">{isAdmin ? "Admin dapat menghapus satu pesan atau seluruh riwayat chat." : "Pesan disimpan di MongoDB. Percakapan diperbarui otomatis setiap beberapa detik."}</p>
          </section>
        )}
      </main>

      <footer>
        <span>© 2026 InfoPermintaan · Demo antarmuka</span>
        <span>Status ditampilkan hanya untuk keperluan simulasi.</span>
      </footer>

      {showLogin && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowLogin(false);
        }}>
          <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-title">
            <button className="close-button" onClick={() => setShowLogin(false)} aria-label="Tutup">×</button>
            <div className="modal-icon">↪</div>
            <span className="eyebrow"><span className="eyebrow-dot" /> VERIFIKASI ULANG</span>
            <h2 id="login-title">{authMode === "admin" ? "Masuk mode admin" : "Masuk untuk melanjutkan"}</h2>
            <p>{authMode === "admin" ? "Masukkan password admin yang sudah diatur di environment Vercel." : "Masuk dengan akun yang dibuat oleh admin untuk membuka ruang chat."}</p>
            <form onSubmit={signIn}>
              {authMode !== "admin" && <>
                <label htmlFor="username">Nama pengguna</label>
                <input id="username" autoComplete="username" minLength={3} maxLength={24} value={username} onChange={(event) => setUsername(event.target.value)} />
              </>}
              <label htmlFor="password">{authMode === "admin" ? "Password admin" : "Kata sandi"}</label>
              <input id="password" type="password" autoComplete="current-password" maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
              {loginError && <p className="form-error" role="alert">{loginError}</p>}
              <button className="primary-button modal-submit" type="submit">{authMode === "admin" ? "Masuk admin" : "Masuk ke chat"} <span aria-hidden="true">→</span></button>
            </form>
          </section>
        </div>
      )}

      {showStickerPicker && (
        <div
          className="modal-backdrop sticker-picker-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !stickerWorking) setShowStickerPicker(false);
          }}
        >
          <section className="sticker-picker" role="dialog" aria-modal="true" aria-labelledby="sticker-picker-title">
            <div className="sticker-picker-heading">
              <div>
                <strong id="sticker-picker-title">Stiker</strong>
                <small>Kirim stiker atau buat koleksi sendiri</small>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowStickerPicker(false)}
                aria-label="Tutup koleksi stiker"
                disabled={stickerWorking}
              >
                ×
              </button>
            </div>
            <div className="sticker-picker-tabs">
              <button type="button" className={stickerTab === "collection" ? "active" : ""} onClick={() => setStickerTab("collection")}>
                Koleksi
              </button>
              <button type="button" className={stickerTab === "create" ? "active" : ""} onClick={() => setStickerTab("create")}>
                Buat stiker
              </button>
            </div>
            {stickerError && <p className="form-error sticker-error" role="alert">{stickerError}</p>}
            {stickerTab === "collection" ? (
              <div className="sticker-picker-content">
                <h3>Stiker cepat</h3>
                <div className="sticker-emoji-grid">
                  {STICKER_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      aria-label={`Kirim stiker ${emoji}`}
                      disabled={stickerWorking}
                      onClick={() => {
                        try {
                          void sendStickerMessage({
                            messageType: "sticker",
                            imageData: makeEmojiStickerImage(emoji),
                          });
                        } catch (requestError) {
                          setStickerError(requestError.message);
                        }
                      }}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                <h3>Stiker saya <span>{customStickers.length}/50</span></h3>
                {customStickers.length ? (
                  <div className="custom-sticker-grid">
                    {customStickers.map((sticker) => (
                      <div className="custom-sticker-card" key={sticker.id}>
                        <button
                          type="button"
                          className="custom-sticker-send"
                          disabled={stickerWorking}
                          onClick={() => sendStickerMessage({ stickerId: sticker.id, messageType: "sticker" })}
                        >
                          <img src={`/api/stickers/${sticker.id}/image`} alt="" loading="lazy" />
                          <span>{sticker.name}</span>
                        </button>
                        <button
                          type="button"
                          className="custom-sticker-delete"
                          aria-label={`Hapus stiker ${sticker.name}`}
                          disabled={stickerWorking}
                          onClick={() => deleteCustomSticker(sticker)}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="sticker-empty">Belum ada stiker pribadi. Buat stiker untuk menyimpannya di sini.</p>
                )}
              </div>
            ) : (
              <div className="sticker-creator">
                <div className="sticker-creator-modes">
                  <button
                    type="button"
                    className={stickerCreatorMode === "emoji" ? "active" : ""}
                    onClick={() => {
                      setStickerCreatorMode("emoji");
                      setStickerPreview("");
                      setStickerName("");
                      setStickerPhotoFile(null);
                    }}
                  >
                    Emoji + teks
                  </button>
                  <button
                    type="button"
                    className={stickerCreatorMode === "photo" ? "active" : ""}
                    onClick={() => {
                      setStickerCreatorMode("photo");
                      setStickerPreview("");
                      setStickerName("");
                      setStickerPhotoFile(null);
                    }}
                  >
                    Dari foto
                  </button>
                </div>
                {stickerCreatorMode === "emoji" ? (
                  <>
                    <div className="sticker-emoji-grid creator-emoji-grid">
                      <button
                        type="button"
                        className={!stickerEmoji ? "selected" : ""}
                        aria-pressed={!stickerEmoji}
                        onClick={() => {
                          setStickerEmoji("");
                          setStickerPreview("");
                        }}
                      >
                        Tanpa emoji
                      </button>
                      {STICKER_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className={stickerEmoji === emoji ? "selected" : ""}
                          aria-pressed={stickerEmoji === emoji}
                          onClick={() => {
                            setStickerEmoji(emoji);
                            setStickerPreview("");
                          }}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                    <div className="sticker-background-options">
                      <span>Latar</span>
                      <button
                        type="button"
                        className={stickerBackgroundMode === "circle" ? "active" : ""}
                        onClick={() => {
                          setStickerBackgroundMode("circle");
                          setStickerPreview("");
                        }}
                      >
                        Lingkaran
                      </button>
                      <button
                        type="button"
                        className={stickerBackgroundMode === "solid" ? "active" : ""}
                        onClick={() => {
                          setStickerBackgroundMode("solid");
                          setStickerPreview("");
                        }}
                      >
                        Polos
                      </button>
                    </div>
                    {stickerBackgroundMode === "solid" && (
                      <label className="sticker-field">
                        Warna latar
                        <input
                          className="sticker-color-input"
                          type="color"
                          value={stickerBackgroundColor}
                          onChange={(event) => {
                            setStickerBackgroundColor(event.target.value);
                            setStickerPreview("");
                          }}
                        />
                      </label>
                    )}
                  </>
                ) : (
                  <>
                    <input
                      ref={stickerFileRef}
                      className="sticker-file-input"
                      type="file"
                      accept="image/*"
                      aria-label="Pilih foto untuk stiker"
                      onChange={handleStickerFileSelection}
                    />
                    <button
                      type="button"
                      className="sticker-upload-button"
                      disabled={stickerWorking}
                      onClick={() => stickerFileRef.current?.click()}
                    >
                      {stickerPreview ? "Pilih foto lain" : "Pilih foto dari perangkat"}
                    </button>
                    <small className="sticker-hint">Foto akan dipotong menjadi persegi.</small>
                  </>
                )}
                <label className="sticker-field">
                  Teks pada stiker (opsional)
                  <textarea
                    value={stickerCaption}
                    onChange={(event) => {
                      const nextCaption = event.target.value.replace(/\r/g, "");
                      if (nextCaption.split("\n").length > 3) {
                        setStickerError("Teks stiker maksimal 3 baris.");
                        return;
                      }
                      setStickerError("");
                      setStickerCaption(nextCaption);
                      setStickerPreview("");
                    }}
                    maxLength={60}
                    rows={3}
                    placeholder="Contoh: Semangat!"
                  />
                  <small className="sticker-hint">Tekan Enter untuk baris baru, maksimal 3 baris.</small>
                </label>
                <label className="sticker-text-size">
                  <span>Ukuran teks <strong>{stickerTextSize}px</strong></span>
                  <input
                    type="range"
                    min="16"
                    max="56"
                    step="1"
                    value={stickerTextSize}
                    onChange={(event) => {
                      setStickerTextSize(Number(event.target.value));
                      setStickerPreview("");
                    }}
                    aria-label="Ukuran teks stiker"
                  />
                </label>
                <label className="sticker-field">
                  Nama stiker
                  <input
                    value={stickerName}
                    onChange={(event) => setStickerName(event.target.value)}
                    maxLength={40}
                    placeholder="Nama untuk koleksi"
                  />
                </label>
                {stickerPreview && <img className="sticker-preview" src={stickerPreview} alt="Pratinjau stiker" />}
                <button
                  type="button"
                  className="primary-button sticker-save-button"
                  disabled={
                    !stickerPreview ||
                    stickerWorking ||
                    (stickerCreatorMode === "emoji" && !stickerEmoji && !stickerCaption.trim())
                  }
                  onClick={saveAndSendSticker}
                >
                  {stickerWorking ? "Menyimpan..." : "Simpan & kirim stiker"}
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {page === "chat" && showPhotoGallery && (
        <div
          className="modal-backdrop photo-gallery-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowPhotoGallery(false);
          }}
        >
          <section className="photo-gallery" role="dialog" aria-modal="true" aria-labelledby="photo-gallery-title">
            <div className="photo-gallery-heading">
              <div>
                <strong id="photo-gallery-title">Foto ruang chat</strong>
                <small>Foto dari semua akun yang masih tersimpan di chat</small>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowPhotoGallery(false)}
                aria-label="Tutup kumpulan foto"
              >
                ×
              </button>
            </div>
            <div className="photo-gallery-content">
              {photoGalleryError && <p className="form-error photo-gallery-error" role="alert">{photoGalleryError}</p>}
              {photoGallery.length > 0 && (
                <div className="photo-gallery-toolbar">
                  <button
                    className="photo-gallery-clear-all"
                    type="button"
                    onClick={clearAllPhotos}
                    disabled={clearingPhotos || clearingChat || deletingMessageId !== null || photoGalleryLoading}
                  >
                    {clearingPhotos ? "Menghapus..." : "Hapus semua foto"}
                  </button>
                </div>
              )}
              {photoGallery.length ? (
                <div className="photo-gallery-grid">
                  {photoGallery.map((photo) => (
                    <div
                      className="photo-gallery-item"
                      key={photo.id}
                    >
                      <button
                        className="photo-gallery-open"
                        type="button"
                        onClick={() => setViewingImageId(photo.id)}
                        aria-label={`Buka foto dari ${photo.username}, tanggal ${new Date(photo.createdAt).toLocaleDateString("id-ID")}`}
                      >
                        <img src={`/api/messages/${photo.id}/image`} alt="" loading="lazy" />
                        <time>{photo.username} · {new Date(photo.createdAt).toLocaleDateString("id-ID")}</time>
                        {photo.text && <span>{photo.text}</span>}
                      </button>
                      <button
                        className="photo-gallery-delete"
                        type="button"
                        onClick={() => deletePhoto(photo)}
                        disabled={deletingMessageId !== null || clearingChat || clearingPhotos}
                        aria-label={`Hapus foto dari ${photo.username}`}
                      >
                        {deletingMessageId === photo.id ? "Menghapus..." : "Hapus"}
                      </button>
                    </div>
                  ))}
                </div>
              ) : !photoGalleryLoading && !photoGalleryError ? (
                <p className="photo-gallery-empty">Belum ada foto di ruang chat.</p>
              ) : null}
              {photoGalleryLoading && <p className="photo-gallery-status">Memuat foto...</p>}
              {photoGalleryHasMore && !photoGalleryLoading && (
                <button className="small-action photo-gallery-more" type="button" onClick={() => loadPhotoGallery()} disabled={Boolean(deletingMessageId) || clearingPhotos}>
                  Muat foto lainnya
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {viewingImageId && (
        <div
          className="modal-backdrop image-viewer-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setViewingImageId(null);
          }}
        >
          <section className="image-viewer" role="dialog" aria-modal="true" aria-label="Foto dalam pesan chat">
            <button
              type="button"
              className="close-button"
              onClick={() => setViewingImageId(null)}
              aria-label="Tutup foto"
              autoFocus
            >
              ×
            </button>
            <img
              className="image-viewer-photo"
              src={`/api/messages/${viewingImageId}/image`}
              alt="Foto dalam pesan chat"
            />
          </section>
        </div>
      )}

      {cameraOpen && (
        <div className="modal-backdrop camera-modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setCameraOpen(false);
        }}>
          <section className="camera-modal" role="dialog" aria-modal="true" aria-labelledby="camera-title">
            <div className="camera-modal-heading">
              <strong id="camera-title">Ambil foto</strong>
              <button type="button" className="close-button" onClick={() => setCameraOpen(false)} aria-label="Tutup kamera">×</button>
            </div>
            <video ref={cameraVideoRef} className="camera-capture-video" autoPlay playsInline muted />
            {cameraError && <p className="camera-error" role="alert">{cameraError}</p>}
            <div className="camera-modal-actions">
              <button
                type="button"
                className="camera-stop-button"
                onClick={() => setCameraFacingMode((mode) => mode === "environment" ? "user" : "environment")}
              >
                Ganti ke kamera {cameraFacingMode === "environment" ? "depan" : "belakang"}
              </button>
              <button type="button" className="camera-allow-button" disabled={Boolean(cameraError) || preparingImage} onClick={captureChatPhoto}>
                Ambil foto
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
