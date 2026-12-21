
const crypto = require("crypto");
const redis = require("../config/redis");

const GUEST_TTL = 60 * 60 * 24;

const createGuest = async () => {
  const guestId = crypto.randomUUID();

  const guestData = {
    id: guestId,
    type: "guest",
    createdAt: new Date().toISOString()
  };

  await redis.set(
    `guest:${guestId}`,
    JSON.stringify(guestData),
    "EX",
    GUEST_TTL
  );

  return guestData;
};

const getGuest = async (guestId) => {
  if (!guestId) return null;

  const data = await redis.get(`guest:${guestId}`);

  return data ? JSON.parse(data) : null;
};

const deleteGuest = async (guestId) => {
  if (!guestId) return;

  await redis.del(`guest:${guestId}`);
};

module.exports = {
  createGuest,
  getGuest,
  deleteGuest
};
