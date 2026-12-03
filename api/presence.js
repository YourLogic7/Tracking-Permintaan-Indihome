import { ObjectId } from "mongodb";
import { api, getCollections, getSession, methodNotAllowed, sendJson } from "../lib/server.js";

const ACTIVE_WINDOW_MS = 45_000;

export default api(async (req, res) => {
  const session = getSession(req);
  if (!session) return sendJson(res, 401, { error: "Silakan masuk terlebih dahulu." });
  if (session.role !== "user" || !ObjectId.isValid(session.userId)) {
    if (req.method === "GET" && session.role === "admin") {
      const { users } = await getCollections();
      const accounts = await users
        .find({}, { projection: { username: 1, lastActiveAt: 1 } })
        .toArray();
      const activeAfter = Date.now() - ACTIVE_WINDOW_MS;
      return sendJson(res, 200, {
        users: accounts.map((account) => ({
          id: account._id.toString(),
          username: account.username,
          active: account.lastActiveAt instanceof Date && account.lastActiveAt.getTime() >= activeAfter,
        })),
      });
    }
    return sendJson(res, 403, { error: "Akun ini tidak memiliki akses ke status pengguna." });
  }

  if (req.method !== "GET" && req.method !== "POST") {
    return methodNotAllowed(res, ["GET", "POST"]);
  }

  const { users } = await getCollections();
  const account = await users.findOne(
    { _id: new ObjectId(session.userId) },
    { projection: { _id: 1, authVersion: 1 } },
  );
  if (!account || (account.authVersion || 0) !== session.authVersion) {
    return sendJson(res, 401, { error: "Sesi akun tidak lagi aktif. Silakan masuk kembali." });
  }

  if (req.method === "POST") {
    await users.updateOne(
      { _id: new ObjectId(session.userId) },
      { $set: { lastActiveAt: new Date() } },
    );
    return sendJson(res, 200, { ok: true });
  }

  const accounts = await users
    .find(
      { _id: { $ne: new ObjectId(session.userId) } },
      { projection: { username: 1, lastActiveAt: 1 } },
    )
    .toArray();
  const activeAfter = Date.now() - ACTIVE_WINDOW_MS;
  return sendJson(res, 200, {
    users: accounts.map((otherAccount) => ({
      id: otherAccount._id.toString(),
      username: otherAccount.username,
      active: otherAccount.lastActiveAt instanceof Date && otherAccount.lastActiveAt.getTime() >= activeAfter,
    })),
  });
});
