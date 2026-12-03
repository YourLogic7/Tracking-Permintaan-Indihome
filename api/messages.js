import { ObjectId } from "mongodb";
import { api, getCollections, getSession, methodNotAllowed, readBody, sendJson } from "../lib/server.js";

const PHOTO_PAGE_SIZE = 30;

export default api(async (req, res) => {
  const session = getSession(req);
  if (!session) return sendJson(res, 401, { error: "Silakan masuk terlebih dahulu." });
  const isAdmin = session.role === "admin";
  if (isAdmin && !["GET", "POST", "PATCH", "DELETE"].includes(req.method)) {
    return sendJson(res, 403, { error: "Metode ini tidak diizinkan untuk admin." });
  }
  if (!isAdmin && (session.role !== "user" || !ObjectId.isValid(session.userId))) {
    return sendJson(res, 403, { error: "Akun ini tidak memiliki akses ke ruang chat." });
  }

  const { messages, users, stickers } = await getCollections();
  let account;
  if (!isAdmin) {
    account = await users.findOne(
      { _id: new ObjectId(session.userId) },
      { projection: { _id: 1, authVersion: 1 } },
    );
    if (!account || (account.authVersion || 0) !== session.authVersion) {
      return sendJson(res, 401, { error: "Sesi akun tidak lagi aktif. Silakan masuk kembali." });
    }
  }
  if (req.method === "DELETE") {
    const { messageId, photoId, clearPhotos } = readBody(req);
    if (clearPhotos === true) {
      const photoFilter = {
        imageType: "image/jpeg",
        messageType: { $ne: "sticker" },
      };
      if (isAdmin) {
        const result = await messages.deleteMany(photoFilter);
        return sendJson(res, 200, { ok: true, deletedCount: result.deletedCount });
      }
      const result = await messages.updateMany(photoFilter, {
        $set: { hiddenFromUsers: true, hiddenFromGalleryForUsers: true },
      });
      return sendJson(res, 200, { ok: true, hiddenCount: result.modifiedCount });
    }
    if (photoId !== undefined) {
      if (typeof photoId !== "string" || !ObjectId.isValid(photoId)) {
        return sendJson(res, 400, { error: "Foto yang akan dihapus tidak valid." });
      }
      const photoFilter = {
        _id: new ObjectId(photoId),
        imageType: "image/jpeg",
        messageType: { $ne: "sticker" },
      };
      if (isAdmin) {
        const result = await messages.deleteOne(photoFilter);
        if (!result.deletedCount) return sendJson(res, 404, { error: "Foto tidak ditemukan di Foto ruang chat." });
        return sendJson(res, 200, { ok: true, deletedId: photoId });
      }
      const result = await messages.updateOne(photoFilter, {
        $set: { hiddenFromUsers: true, hiddenFromGalleryForUsers: true },
      });
      if (!result.matchedCount) return sendJson(res, 404, { error: "Foto tidak ditemukan di Foto ruang chat." });
      return sendJson(res, 200, { ok: true, hiddenId: photoId });
    }
    if (messageId !== undefined) {
      if (typeof messageId !== "string" || !ObjectId.isValid(messageId)) {
        return sendJson(res, 400, { error: "Pesan yang akan dihapus tidak valid." });
      }
      const message = await messages.findOne(
        { _id: new ObjectId(messageId) },
        { projection: { imageType: 1, messageType: 1 } },
      );
      if (!message) return sendJson(res, 404, { error: "Pesan tidak ditemukan." });
      if (message.imageType === "image/jpeg" && message.messageType !== "sticker") {
        return sendJson(res, 400, { error: "Foto hanya dapat dihapus dari Foto ruang chat." });
      }
      const result = await messages.deleteOne({ _id: new ObjectId(messageId) });
      if (!result.deletedCount) return sendJson(res, 404, { error: "Pesan tidak ditemukan." });
      return sendJson(res, 200, { ok: true, deletedId: messageId });
    }

    if (!isAdmin) {
      await messages.updateMany(
        { hiddenFromUsers: { $ne: true } },
        { $set: { hiddenFromUsers: true } },
      );
      return sendJson(res, 200, { ok: true, clearedForUsers: true });
    }

    await messages.updateMany(
      { imageType: "image/jpeg", messageType: { $ne: "sticker" } },
      { $set: { hiddenFromChat: true } },
    );
    const result = await messages.deleteMany({
      $or: [
        { imageType: { $ne: "image/jpeg" } },
        { messageType: "sticker" },
      ],
    });
    return sendJson(res, 200, { ok: true, deletedCount: result.deletedCount });
  }

  if (req.method === "PATCH") {
    const { messageId, text: rawText } = readBody(req);
    if (typeof messageId !== "string" || !ObjectId.isValid(messageId)) {
      return sendJson(res, 400, { error: "Pesan yang akan diedit tidak valid." });
    }
    if (typeof rawText !== "string") {
      return sendJson(res, 400, { error: "Isi pesan tidak valid." });
    }
    const text = rawText.trim();
    if (text.length > 1000) {
      return sendJson(res, 400, { error: "Pesan harus terdiri dari maksimal 1000 karakter." });
    }

    const messageIdObject = new ObjectId(messageId);
    const existing = await messages.findOne(
      { _id: messageIdObject },
      { projection: { senderId: 1, imageType: 1 } },
    );
    if (!existing) return sendJson(res, 404, { error: "Pesan tidak ditemukan." });
    if (existing.senderId !== session.userId) {
      return sendJson(res, 403, { error: "Anda hanya dapat mengedit pesan milik sendiri." });
    }
    if (!text && !existing.imageType) {
      return sendJson(res, 400, { error: "Isi pesan tidak boleh kosong." });
    }

    const editedAt = new Date();
    const result = await messages.updateOne(
      { _id: messageIdObject, senderId: session.userId },
      { $set: { text, editedAt } },
    );
    if (!result.matchedCount) return sendJson(res, 404, { error: "Pesan tidak ditemukan." });
    return sendJson(res, 200, { message: { id: messageId, text, editedAt } });
  }

  if (req.method === "GET") {
    if (req.query.media === "photos") {
      const photoFilter = {
        imageType: "image/jpeg",
        messageType: { $ne: "sticker" },
      };
      if (!isAdmin) photoFilter.hiddenFromGalleryForUsers = { $ne: true };
      const before = typeof req.query.before === "string" ? req.query.before : "";
      if (before) {
        if (!ObjectId.isValid(before)) return sendJson(res, 400, { error: "Penanda halaman foto tidak valid." });
        const cursor = await messages.findOne(
          {
            imageType: "image/jpeg",
            messageType: { $ne: "sticker" },
            _id: new ObjectId(before),
          },
          { projection: { _id: 1, createdAt: 1 } },
        );
        if (!cursor) return sendJson(res, 400, { error: "Penanda halaman foto sudah tidak tersedia." });
        photoFilter.$or = [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
        ];
      }

      const result = await messages
        .find(photoFilter, { projection: { createdAt: 1, text: 1 } })
        .sort({ createdAt: -1, _id: -1 })
        .limit(PHOTO_PAGE_SIZE + 1)
        .toArray();
      const hasMore = result.length > PHOTO_PAGE_SIZE;
      const photos = result.slice(0, PHOTO_PAGE_SIZE);
      return sendJson(res, 200, {
        photos: photos.map((photo) => ({
          id: photo._id.toString(),
          username: photo.username,
          text: photo.text,
          createdAt: photo.createdAt,
        })),
        hasMore,
        nextCursor: hasMore ? photos[photos.length - 1]._id.toString() : null,
      });
    }

    const messageFilter = { hiddenFromChat: { $ne: true } };
    if (!isAdmin) messageFilter.hiddenFromUsers = { $ne: true };
    const query = messages
      .find(
        messageFilter,
        { projection: { senderId: 1, username: 1, text: 1, imageType: 1, audioType: 1, messageType: 1, createdAt: 1, editedAt: 1, replyTo: 1, readBy: 1 } },
      )
      .sort({ createdAt: -1, _id: -1 });
    if (!isAdmin) query.limit(50);
    const recent = await query.toArray();
    if (!isAdmin && recent.length) {
      await messages.updateMany(
        {
          _id: { $in: recent.map((message) => message._id) },
          senderId: { $ne: session.userId },
          readBy: { $ne: session.userId },
        },
        { $addToSet: { readBy: session.userId } },
      );
    }
    return sendJson(res, 200, {
      messages: recent.reverse().map((message) => ({
        id: message._id.toString(),
        senderId: message.senderId,
        username: message.username,
        text: message.text,
        imageType: message.imageType,
        audioType: message.audioType,
        messageType: message.messageType,
        createdAt: message.createdAt,
        editedAt: message.editedAt,
        replyTo: message.replyTo,
        isRead: (message.readBy || []).some((userId) => userId !== message.senderId),
      })),
    });
  }

  if (req.method !== "POST") return methodNotAllowed(res, ["GET", "POST", "PATCH", "DELETE"]);

  const { text: rawText, imageData, audioData, audioType, replyToId, messageType, stickerId } = readBody(req);
  const text = typeof rawText === "string" ? rawText.trim() : "";
  if (text.length > 1000) {
    return sendJson(res, 400, { error: "Pesan harus terdiri dari 1–1000 karakter." });
  }
  if (messageType !== undefined && messageType !== "sticker" && messageType !== "voice") {
    return sendJson(res, 400, { error: "Jenis pesan tidak valid." });
  }
  if (!text && imageData === undefined && stickerId === undefined && audioData === undefined) {
    return sendJson(res, 400, { error: "Tulis pesan atau lampirkan foto." });
  }

  let image;
  let audio;
  if (stickerId !== undefined) {
    if (
      messageType !== "sticker" ||
      typeof stickerId !== "string" ||
      !ObjectId.isValid(stickerId) ||
      imageData !== undefined ||
      audioData !== undefined ||
      audioType !== undefined
    ) {
      return sendJson(res, 400, { error: "Stiker yang dipilih tidak valid." });
    }
    const sticker = await stickers.findOne(
      { _id: new ObjectId(stickerId), ownerId: session.userId },
      { projection: { imageData: 1, imageType: 1 } },
    );
    if (!sticker || sticker.imageType !== "image/jpeg") {
      return sendJson(res, 404, { error: "Stiker tidak ditemukan di koleksi Anda." });
    }
    image = { imageData: sticker.imageData, imageType: sticker.imageType };
  } else if (audioData !== undefined || audioType !== undefined || messageType === "voice") {
    const audioMatch = typeof audioData === "string" && audioData.length <= 4_200_000
      ? audioData.match(/^data:(audio\/(?:webm|mp4|ogg|wav));base64,([A-Za-z0-9+/]+={0,2})$/)
      : null;
    if (
      messageType !== "voice" ||
      typeof audioType !== "string" ||
      !audioMatch ||
      audioMatch[1] !== audioType ||
      imageData !== undefined ||
      stickerId !== undefined
    ) {
      return sendJson(res, 400, { error: "Pesan suara tidak valid." });
    }
    const content = Buffer.from(audioMatch[2], "base64");
    if (
      content.length === 0 ||
      content.length > 3 * 1024 * 1024 ||
      content.toString("base64") !== audioMatch[2]
    ) {
      return sendJson(res, 400, { error: "Ukuran pesan suara maksimal 3 MB." });
    }
    audio = { audioData, audioType };
  } else if (imageData !== undefined) {
    if (audioData !== undefined || audioType !== undefined) {
      return sendJson(res, 400, { error: "Lampiran foto dan pesan suara tidak dapat dikirim bersamaan." });
    }
    const match = typeof imageData === "string" && imageData.length <= 1_400_000
      ? imageData.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/)
      : null;
    if (!match) return sendJson(res, 400, { error: "Format foto tidak valid." });
    const content = Buffer.from(match[1], "base64");
    if (content.length > 1024 * 1024) {
      return sendJson(res, 400, { error: "Ukuran foto maksimal 1 MB." });
    }
    if (content.length < 3 || content[0] !== 0xff || content[1] !== 0xd8 || content[2] !== 0xff || content.toString("base64") !== match[1]) {
      return sendJson(res, 400, { error: "Format foto tidak valid." });
    }
    image = { imageData, imageType: "image/jpeg" };
  } else if (messageType === "sticker") {
    return sendJson(res, 400, { error: "Data stiker tidak tersedia." });
  }

  let replyTo;
  if (replyToId !== undefined) {
    if (typeof replyToId !== "string" || !ObjectId.isValid(replyToId)) {
      return sendJson(res, 400, { error: "Pesan yang dibalas tidak valid." });
    }
    const repliedMessage = await messages.findOne(
      { _id: new ObjectId(replyToId) },
      { projection: { username: 1, text: 1, imageType: 1, audioType: 1, messageType: 1 } },
    );
    if (!repliedMessage) return sendJson(res, 404, { error: "Pesan yang dibalas tidak ditemukan." });
    replyTo = {
      id: repliedMessage._id.toString(),
      username: repliedMessage.username,
      text: repliedMessage.text || (repliedMessage.imageType
        ? repliedMessage.messageType === "sticker" ? "Stiker" : "Foto"
        : repliedMessage.audioType ? "Pesan suara" : ""),
    };
  }

  const message = {
    senderId: session.userId,
    username: session.username,
    text,
    ...image,
    ...audio,
    ...(messageType ? { messageType } : {}),
    createdAt: new Date(),
    ...(replyTo ? { replyTo } : {}),
  };
  const result = await messages.insertOne(message);
  return sendJson(res, 201, {
    message: {
      id: result.insertedId.toString(),
      senderId: message.senderId,
      username: message.username,
      text: message.text,
      imageType: message.imageType,
      audioType: message.audioType,
      messageType: message.messageType,
      createdAt: message.createdAt,
      replyTo: message.replyTo,
    },
  });
});
