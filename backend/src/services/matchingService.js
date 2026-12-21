
const crypto = require("crypto");
const redis = require("../config/redis");

const QUEUE_KEY = "match:queue";

// A waiting socket must refresh its alive key periodically.
const ALIVE_TTL = 60;

// Active match metadata expires automatically after 24 hours.
const MATCH_TTL = 60 * 60 * 24;

// Atomic matching operation
const MATCH_SCRIPT = `
  local queue = KEYS[1]
  local socketId = ARGV[1]
  local roomId = ARGV[2]
  local aliveTTL = tonumber(ARGV[3])
  local matchTTL = tonumber(ARGV[4])

  -- Remove duplicate queue entries for this socket
  redis.call("LREM", queue, 0, socketId)

  -- Mark this socket as alive
  redis.call("SET", "match:alive:" .. socketId, "1", "EX", aliveTTL)

  while redis.call("LLEN", queue) > 0 do
    local candidate = redis.call("LPOP", queue)

    if candidate ~= socketId then
      local alive = redis.call("EXISTS", "match:alive:" .. candidate)
      local room = redis.call("GET", "match:room:" .. candidate)
      local peer = redis.call("GET", "match:peer:" .. candidate)

      if alive == 1 and not room and not peer then
        redis.call(
          "SET",
          "match:room:" .. candidate,
          roomId,
          "EX",
          matchTTL
        )

        redis.call(
          "SET",
          "match:room:" .. socketId,
          roomId,
          "EX",
          matchTTL
        )

        redis.call(
          "SET",
          "match:peer:" .. candidate,
          socketId,
          "EX",
          matchTTL
        )

        redis.call(
          "SET",
          "match:peer:" .. socketId,
          candidate,
          "EX",
          matchTTL
        )

        return candidate
      end
    end
  end

  -- No stranger found. Add this socket to the waiting queue.
  redis.call("RPUSH", queue, socketId)

  return false
`;

// Atomic leave operation
const LEAVE_SCRIPT = `
  local socketId = ARGV[1]

  local roomKey = "match:room:" .. socketId
  local peerKey = "match:peer:" .. socketId
  local aliveKey = "match:alive:" .. socketId

  local roomId = redis.call("GET", roomKey)
  local peerId = redis.call("GET", peerKey)

  -- Remove this socket from queue and its own state
  redis.call("LREM", KEYS[1], 0, socketId)

  redis.call(
    "DEL",
    roomKey,
    peerKey,
    aliveKey
  )

  -- Remove the peer's state only if it still points to this socket
  if peerId then
    local peerKeyOfPeer = "match:peer:" .. peerId
    local peerRoomKey = "match:room:" .. peerId

    local peerOfPeer = redis.call("GET", peerKeyOfPeer)

    if peerOfPeer == socketId then
      redis.call(
        "DEL",
        peerKeyOfPeer,
        peerRoomKey
      )
    end
  end

  return {
    roomId or "",
    peerId or ""
  }
`;

// Get match atomically and verify both sides
const GET_MATCH_SCRIPT = `
  local socketId = ARGV[1]

  local roomId = redis.call("GET", "match:room:" .. socketId)
  local peerId = redis.call("GET", "match:peer:" .. socketId)

  if not roomId or not peerId then
    return false
  end

  local peerRoom = redis.call("GET", "match:room:" .. peerId)
  local peerPeer = redis.call("GET", "match:peer:" .. peerId)

  if peerRoom ~= roomId or peerPeer ~= socketId then
    return false
  end

  return { roomId, peerId }
`;

// Start matching
const startMatching = async (socketId) => {
  if (!socketId) {
    throw new Error("Socket ID is required");
  }

  const roomId = crypto.randomUUID();

  const peerId = await redis.eval(
    MATCH_SCRIPT,
    1,
    QUEUE_KEY,
    socketId,
    roomId,
    ALIVE_TTL,
    MATCH_TTL
  );

  if (!peerId) {
    return {
      matched: false,
      roomId: null,
      peerId: null
    };
  }

  return {
    matched: true,
    roomId,
    peerId
  };
};

// Refresh alive key
const refreshAlive = async (socketId) => {
  if (!socketId) return false;

  const result = await redis.expire(
    `match:alive:${socketId}`,
    ALIVE_TTL
  );

  return result === 1;
};

// Remove from waiting queue
const removeFromQueue = async (socketId) => {
  if (!socketId) return;

  await redis.lrem(
    QUEUE_KEY,
    0,
    socketId
  );
};

// Leave active match or waiting queue
const leaveMatch = async (socketId) => {
  if (!socketId) {
    return {
      roomId: null,
      peerId: null
    };
  }

  const result = await redis.eval(
    LEAVE_SCRIPT,
    1,
    QUEUE_KEY,
    socketId
  );

  return {
    roomId: result?.[0] || null,
    peerId: result?.[1] || null
  };
};

// Get active match
const getMatch = async (socketId) => {
  if (!socketId) return null;

  const result = await redis.eval(
    GET_MATCH_SCRIPT,
    0,
    socketId
  );

  if (!result || !result[0] || !result[1]) {
    return null;
  }

  return {
    roomId: result[0],
    peerId: result[1]
  };
};

module.exports = {
  startMatching,
  refreshAlive,
  removeFromQueue,
  leaveMatch,
  getMatch
};
