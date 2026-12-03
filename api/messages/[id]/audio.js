import { ObjectId } from "mongodb";
import { api, getCollections, getSession, methodNotAllowed } from "../../../lib/server.js";

const AUDIO_TYPES = new Set(["audio/webm", "audio/mp4", "audio/ogg", "audio/wav"]);

export default api(async (req, res) => {
  if (req.method !== "GET") return methodNotAllowed(res, ["GET"]);

  const session = getSession(req);
  if (!session) {
    res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
    return;
  }
  const isAdmin = session.role === "admin";
  if (!isAdmin && (session.role !== "user" || !ObjectId.isValid(session.userId))) {
    res.status(403).json({ error: "Akun ini tidak memiliki akses ke ruang chat." });
    return;
  }
  if (typeof req.query.id !== "string" || !ObjectId.isValid(req.query.id)) {
    res.status(400).json({ error: "Pesan suara tidak valid." });
    return;
  }

  const { messages, users } = await getCollections();
  if (!isAdmin) {
    const account = await users.findOne(
      { _id: new ObjectId(session.userId) },
      { projection: { _id: 1, authVersion: 1 } },
    );
    if (!account || (account.authVersion || 0) !== session.authVersion) {
      res.status(401).json({ error: "Sesi akun tidak lagi aktif. Silakan masuk kembali." });
      return;
    }
  }

  const message = await messages.findOne(
    { _id: new ObjectId(req.query.id), messageType: "voice" },
    { projection: { audioData: 1, audioType: 1, hiddenFromUsers: 1 } },
  );
  if (
    typeof message?.audioData !== "string" ||
    !AUDIO_TYPES.has(message.audioType) ||
    (!isAdmin && message.hiddenFromUsers)
  ) {
    res.status(404).json({ error: "Pesan suara tidak ditemukan." });
    return;
  }

  const match = message.audioData.match(/^data:(audio\/(?:webm|mp4|ogg|wav));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[1] !== message.audioType) {
    res.status(500).json({ error: "Pesan suara tersimpan dalam format yang tidak valid." });
    return;
  }
  const content = Buffer.from(match[2], "base64");
  if (
    content.length === 0 ||
    content.length > 3 * 1024 * 1024 ||
    content.toString("base64") !== match[2]
  ) {
    res.status(500).json({ error: "Pesan suara tersimpan dalam format yang tidak valid." });
    return;
  }

  res.setHeader("Content-Type", message.audioType);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", "inline");
  res.status(200).send(content);
});
