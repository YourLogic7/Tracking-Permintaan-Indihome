import { ObjectId } from "mongodb";
import { api, getCollections, getSession, methodNotAllowed, readBody, sendJson } from "../lib/server.js";

const MAX_STICKERS_PER_USER = 50;

export default api(async (req, res) => {
  const session = getSession(req);
  if (!session) return sendJson(res, 401, { error: "Silakan masuk terlebih dahulu." });
  const isAdmin = session.role === "admin";
  if (!isAdmin && (session.role !== "user" || !ObjectId.isValid(session.userId))) {
    return sendJson(res, 403, { error: "Akun ini tidak memiliki akses ke koleksi stiker." });
  }

  const { stickers, users, messages } = await getCollections();
  if (!isAdmin) {
    const account = await users.findOne(
      { _id: new ObjectId(session.userId) },
      { projection: { _id: 1, authVersion: 1 } },
    );
    if (!account || (account.authVersion || 0) !== session.authVersion) {
      return sendJson(res, 401, { error: "Sesi akun tidak lagi aktif. Silakan masuk kembali." });
    }
  }

  if (req.method === "GET") {
    const collection = await stickers
      .find({ ownerId: session.userId }, { projection: { name: 1, createdAt: 1 } })
      .sort({ createdAt: -1 })
      .limit(MAX_STICKERS_PER_USER)
      .toArray();
    return sendJson(res, 200, {
      stickers: collection.map((sticker) => ({
        id: sticker._id.toString(),
        name: sticker.name,
        createdAt: sticker.createdAt,
      })),
    });
  }

  if (req.method === "POST") {
    const { name: rawName, imageData: rawImageData, sourceMessageId } = readBody(req);
    let name;
    let imageData = rawImageData;
    if (sourceMessageId !== undefined) {
      if (typeof sourceMessageId !== "string" || !ObjectId.isValid(sourceMessageId)) {
        return sendJson(res, 400, { error: "Pesan stiker tidak valid." });
      }
      const sourceMessage = await messages.findOne(
        { _id: new ObjectId(sourceMessageId), messageType: "sticker", imageType: "image/jpeg" },
        { projection: { username: 1, imageData: 1 } },
      );
      if (!sourceMessage?.imageData) {
        return sendJson(res, 404, { error: "Stiker dari pesan ini tidak ditemukan." });
      }
      name = `Stiker dari ${sourceMessage.username}`.slice(0, 40);
      imageData = sourceMessage.imageData;
    } else {
      name = typeof rawName === "string" ? rawName.trim() : "";
      if (!name || name.length > 40) {
        return sendJson(res, 400, { error: "Nama stiker wajib diisi dan maksimal 40 karakter." });
      }
    }
    const match = typeof imageData === "string" && imageData.length <= 1_400_000
      ? imageData.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/)
      : null;
    if (!match) return sendJson(res, 400, { error: "Format stiker tidak valid." });
    const content = Buffer.from(match[1], "base64");
    if (
      content.length < 3 ||
      content.length > 1024 * 1024 ||
      content[0] !== 0xff ||
      content[1] !== 0xd8 ||
      content[2] !== 0xff ||
      content.toString("base64") !== match[1]
    ) {
      return sendJson(res, 400, { error: "Stiker harus berupa JPEG maksimal 1 MB." });
    }

    const count = await stickers.countDocuments({ ownerId: session.userId });
    if (count >= MAX_STICKERS_PER_USER) {
      return sendJson(res, 409, { error: "Koleksi sudah mencapai 50 stiker. Hapus stiker lama untuk menambah yang baru." });
    }
    const sticker = {
      ownerId: session.userId,
      name,
      imageData,
      imageType: "image/jpeg",
      createdAt: new Date(),
    };
    const result = await stickers.insertOne(sticker);
    return sendJson(res, 201, {
      sticker: {
        id: result.insertedId.toString(),
        name: sticker.name,
        createdAt: sticker.createdAt,
      },
    });
  }

  if (req.method === "DELETE") {
    const { stickerId } = readBody(req);
    if (typeof stickerId !== "string" || !ObjectId.isValid(stickerId)) {
      return sendJson(res, 400, { error: "Stiker yang akan dihapus tidak valid." });
    }
    const result = await stickers.deleteOne({
      _id: new ObjectId(stickerId),
      ownerId: session.userId,
    });
    if (!result.deletedCount) return sendJson(res, 404, { error: "Stiker tidak ditemukan di koleksi Anda." });
    return sendJson(res, 200, { ok: true, deletedId: stickerId });
  }

  return methodNotAllowed(res, ["GET", "POST", "DELETE"]);
});
