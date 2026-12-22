
const crypto = require("crypto");
const redis = require("../config/redis");

const QUEUE_KEY = "match:queue";

const ALIVE_TTL = 120;
const MATCH_TTL = 60 * 60 * 24;

// Atomic matching with identity protection
const MATCH_SCRIPT = `
  local queue = KEYS[1]

  local socketId = ARGV[1]
  local roomId = ARGV[2]
  local identityId = ARGV[3]

  local aliveTTL = tonumber(ARGV[4])
  local matchTTL = tonumber(ARGV[5])

  local ownAliveKey = "match:alive:" .. socketId
  local ownIdentityKey = "match:identity:" .. socketId

  local ownRoomKey = "match:room:" .. socketId
  local ownPeerKey = "match:peer:" .. socketId

  -- Remove duplicate entries
  redis.call("LREM", queue, 0, socketId)

  -- Mark current socket alive
  redis.call("SET", ownAliveKey, "1", "EX", aliveTTL)

  -- Store authenticated identity for self-match prevention
  redis.call(
    "SET",
    ownIdentityKey,
    identityId,
    "EX",
    matchTTL
  )

  -- Process only the entries currently in the queue.
  -- This prevents infinite loops when same-identity sockets exist.
  local queueLength = redis.call("LLEN", queue)

  for i = 1, queueLength do
    local candidate = redis.call("LPOP", queue)

    if candidate and candidate ~= socketId then
      local candidateAlive = redis.call(
        "EXISTS",
        "match:alive:" .. candidate
      )

      local candidateIdentity = redis.call(
        "GET",
        "match:identity:" .. candidate
      )

      local candidateRoom = redis.call(
        "GET",
        "match:room:" .. candidate
      )

      local candidatePeer = redis.call(
        "GET",
        "match:peer:" .. candidate
      )

      -- Candidate must be alive, available and have a known identity.
      if candidateAlive == 1
        and not candidateRoom
        and not candidatePeer
        and candidateIdentity
      then

        -- Never match two sockets belonging to the same identity.
        if candidateIdentity == identityId then
          redis.call("RPUSH", queue, candidate)

        else
          redis.call(
            "SET",
            "match:room:" .. candidate,
            roomId,
            "EX",
            matchTTL
          )

          redis.call(
            "SET",
            ownRoomKey,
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
            ownPeerKey,
            candidate,
            "EX",
            matchTTL
          )

          return candidate
        end
      end
    end
  end

  -- No suitable stranger found
  redis.call("RPUSH", queue, socketId)

  return false
`;

// Atomic leave operation
const LEAVE_SCRIPT = `
  local socketId = ARGV[1]

  local roomKey = "match:room:" .. socketId
  local peerKey = "match:peer:" .. socketId
  local aliveKey = "match:alive:" .. socketId
  local identityKey = "match:identity:" .. socketId

  local roomId = redis.call("GET", roomKey)
  local peerId = redis.call("GET", peerKey)

  -- Remove socket from queue
  redis.call("LREM", KEYS[1], 0, socketId)

  -- Delete own matching state
  redis.call(
    "DEL",
    roomKey,
    peerKey,
    aliveKey,
    identityKey
  )

  if peerId then
    local peerRoomKey = "match:room:" .. peerId
    local peerPeerKey = "match:peer:" .. peerId

    local peerOfPeer = redis.call("GET", peerPeerKey)
    local peerRoom = redis.call("GET", peerRoomKey)

    -- Clear peer state only if it still belongs to this match
    if peerOfPeer == socketId
      and (not roomId or peerRoom == roomId)
    then
      redis.call(
        "DEL",
        peerRoomKey,
        peerPeerKey
      )
    end
  end

  return {
    roomId or "",
    peerId or ""
  }
`;

// Refresh alive and active match TTLs
const REFRESH_ALIVE_SCRIPT = `
  local aliveKey = KEYS[1]
  local identityKey = KEYS[2]
  local roomKey = KEYS[3]
  local peerKey = KEYS[4]

  local socketId = ARGV[1]
  local aliveTTL = tonumber(ARGV[2])
  local matchTTL = tonumber(ARGV[3])

  -- Recreate alive key if it expired
  redis.call(
    "SET",
    aliveKey,
    "1",
    "EX",
    aliveTTL
  )

  -- Keep identity metadata alive
  if redis.call("EXISTS", identityKey) == 1 then
    redis.call("EXPIRE", identityKey, matchTTL)
  end

  local roomId = redis.call("GET", roomKey)
  local peerId = redis.call("GET", peerKey)

  if roomId and peerId then
    redis.call("EXPIRE", roomKey, matchTTL)
    redis.call("EXPIRE", peerKey, matchTTL)

    local peerRoomKey = "match:room:" .. peerId
    local peerPeerKey = "match:peer:" .. peerId

    local peerRoom = redis.call("GET", peerRoomKey)
    local peerPeer = redis.call("GET", peerPeerKey)

    -- Extend the other side of the same active match
    if peerRoom == roomId and peerPeer == socketId then
      redis.call("EXPIRE", peerRoomKey, matchTTL)
      redis.call("EXPIRE", peerPeerKey, matchTTL)
    end
  end

  return 1
`;

// Get active match and verify both sides
const GET_MATCH_SCRIPT = `
  local socketId = ARGV[1]

  local roomKey = "match:room:" .. socketId
  local peerKey = "match:peer:" .. socketId
  local aliveKey = "match:alive:" .. socketId

  local roomId = redis.call("GET", roomKey)
  local peerId = redis.call("GET", peerKey)

  local alive = redis.call("EXISTS", aliveKey)

  if not roomId or not peerId or alive ~= 1 then
    redis.call("DEL", roomKey, peerKey)
    return false
  end

  local peerRoomKey = "match:room:" .. peerId
  local peerPeerKey = "match:peer:" .. peerId
  local peerAliveKey = "match:alive:" .. peerId

  local peerRoom = redis.call("GET", peerRoomKey)
  local peerPeer = redis.call("GET", peerPeerKey)

  local peerAlive = redis.call("EXISTS", peerAliveKey)

  if peerRoom ~= roomId
    or peerPeer ~= socketId
    or peerAlive ~= 1
  then

    -- Clear only stale reciprocal state
    if peerRoom == roomId and peerPeer == socketId then
      redis.call(
        "DEL",
        peerRoomKey,
        peerPeerKey
      )
    end

    redis.call("DEL", roomKey, peerKey)

    return false
  end

  return {
    roomId,
    peerId
  }
`;

// Start matching
const startMatching = async (socketId, identityId) => {
  if (!socketId) {
    throw new Error("Socket ID is required");
  }

  if (!identityId) {
    throw new Error("Identity ID is required");
  }

  // Avoid replacing an existing valid match
  const existing = await getMatch(socketId);

  if (existing) {
    return {
      matched: true,
      roomId: existing.roomId,
      peerId: existing.peerId
    };
  }

  const roomId = crypto.randomUUID();

  const peerId = await redis.eval(
    MATCH_SCRIPT,
    1,
    QUEUE_KEY,
    socketId,
    roomId,
    identityId,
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

// Refresh alive key and active match metadata
const refreshAlive = async (socketId) => {
  if (!socketId) return false;

  const result = await redis.eval(
    REFRESH_ALIVE_SCRIPT,
    4,
    `match:alive:${socketId}`,
    `match:identity:${socketId}`,
    `match:room:${socketId}`,
    `match:peer:${socketId}`,
    socketId,
    ALIVE_TTL,
    MATCH_TTL
  );

  return result === 1;
};

// Remove socket from waiting queue
const removeFromQueue = async (socketId) => {
  if (!socketId) return 0;

  return redis.lrem(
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
