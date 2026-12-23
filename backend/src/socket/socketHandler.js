const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const User = require("../models/User");
const redis = require("../config/redis");
const { getGuest } = require("../services/guestService");

const {
  startMatching,
  refreshAlive,
  leaveMatch,
  getMatch
} = require("../services/matchingService");

const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

// Socket Authentication
async function authenticateSocket(socket, next) {
  try {
    const { guestId, token } = socket.handshake.auth || {};

    // Member Authentication
    if (token) {
      const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET,
        { issuer: "stranger-chat" }
      );

      if (!decoded.id || !decoded.jti) {
        return next(new Error("Invalid authentication token"));
      }

      const revoked = await redis.exists(`revoked:${decoded.jti}`);

      if (revoked) {
        return next(new Error("Session revoked"));
      }

      const user = await User.findById(decoded.id);

      if (!user || user.status !== "active") {
        return next(new Error("Account unavailable"));
      }

      socket.identity = {
        id: user._id.toString(),
        type: "member"
      };

      return next();
    }

    // Guest Authentication
    if (guestId) {
      const guest = await getGuest(guestId);

      if (!guest) {
        return next(new Error("Guest session expired"));
      }

      socket.identity = {
        id: guest.id,
        type: "guest"
      };

      return next();
    }

    return next(new Error("Authentication required"));

  } catch (error) {
    console.error("Socket authentication:", error.message);
    return next(new Error("Socket authentication failed"));
  }
}

// Start a new match
async function findStranger(io, socket) {
  // Retry a few times if Redis returns stale socket IDs.
  for (let attempt = 0; attempt < 3; attempt++) {
const result = await startMatching(
  socket.id,
  socket.identity.id
);
    if (!result.matched) {
      socket.emit("match:waiting", {
        message: "Finding a stranger..."
      });
      return;
    }

    const peerSocket = io.sockets.sockets.get(result.peerId);

    if (!peerSocket || !peerSocket.connected) {
      await leaveMatch(socket.id);
      continue;
    }

    await socket.join(result.roomId);
    await peerSocket.join(result.roomId);

    socket.emit("match:found", {
      roomId: result.roomId
    });

    peerSocket.emit("match:found", {
      roomId: result.roomId
    });

    console.log("Matched:", socket.id, result.peerId);
    return;
  }

  socket.emit("match:error", {
    message: "Unable to find a stranger. Please try again."
  });
}

// End current match
async function endCurrentMatch(io, socket, reason) {
  const result = await leaveMatch(socket.id);

  if (result.roomId) {
    await socket.leave(result.roomId);
  }

  if (result.peerId) {
    const peerSocket = io.sockets.sockets.get(result.peerId);

    if (peerSocket) {
      if (result.roomId) {
        await peerSocket.leave(result.roomId);
      }

      peerSocket.emit("match:ended", {
        reason
      });
    }
  }

  return result;
}

// Socket Setup
function setupSocket(io) {
  io.use(authenticateSocket);

  io.on("connection", (socket) => {
    console.log(
      "Authenticated user connected:",
      socket.identity.type,
      socket.id
    );

    socket.data.matchingBusy = false;
    socket.data.lastMessageAt = 0;

    // Keep Redis alive key refreshed while connected.
    const heartbeat = setInterval(() => {
      refreshAlive(socket.id).catch((error) => {
        console.error("Heartbeat error:", error.message);
      });
    }, 45000);

    // Start Matching
    socket.on("match:start", async () => {
      if (socket.data.matchingBusy) {
        socket.emit("match:waiting", {
          message: "Your matching request is being processed."
        });
        return;
      }

      socket.data.matchingBusy = true;

      try {
        const current = await getMatch(socket.id);

        if (current) {
          socket.emit("match:found", {
            roomId: current.roomId
          });
          return;
        }

        await findStranger(io, socket);

      } catch (error) {
        console.error("Matching error:", error.message);

        socket.emit("match:error", {
          message: "Matching failed. Please try again."
        });

      } finally {
        socket.data.matchingBusy = false;
      }
    });

    // Send Message
    
socket.on("chat:send", async (data) => {
  const clientMessageId =
    typeof data?.clientMessageId === "string" &&
    data.clientMessageId.length <= 100
      ? data.clientMessageId
      : null;

  const sendError = (message) => {
    socket.emit("chat:error", {
      message,
      clientMessageId
    });
  };

  try {
    const now = Date.now();

    if (now - socket.data.lastMessageAt < 150) {
      sendError("Please slow down.");
      return;
    }

    if (
      !data ||
      typeof data.message !== "string" ||
      !data.message.trim() ||
      data.message.length > 2000
    ) {
      sendError("Invalid message.");
      return;
    }

    const match = await getMatch(socket.id);

    if (!match) {
      sendError("You are not connected to anyone.");

      socket.emit("match:ended", {
        reason: "stranger_disconnected"
      });

      return;
    }

    const peerSocket = io.sockets.sockets.get(match.peerId);

    if (!peerSocket || !peerSocket.connected) {
      await endCurrentMatch(
        io,
        socket,
        "stranger_disconnected"
      );

      socket.emit("match:ended", {
        reason: "stranger_disconnected"
      });

      sendError("Stranger disconnected.");
      return;
    }

    socket.data.lastMessageAt = now;

    const replyToId =
      typeof data.replyToId === "string" && data.replyToId.length <= 100
        ? data.replyToId
        : null;

    // Only the id is relayed: each client quotes from its own history,
    // so a sender cannot fake what the other person said.
    const message = {
      id: crypto.randomUUID(),
      replyToId,
      message: data.message.trim(),
      createdAt: new Date().toISOString()
    };

    peerSocket.emit("chat:message", message);

    socket.emit("chat:delivered", {
      messageId: message.id,
      clientMessageId
    });

  } catch (error) {
    console.error("Chat error:", error.message);

    sendError("Message could not be sent.");
  }
});


    // Typing and seen are relayed through the Socket.IO room, so they
    // cost no Redis commands.
    const relayToPeer = (event, payload) => {
      const roomId = [...socket.rooms].find((room) => room !== socket.id);
      if (roomId) socket.to(roomId).emit(event, payload);
    };

    socket.on("chat:typing", (data) => {
      relayToPeer("chat:typing", { isTyping: data?.isTyping === true });
    });

    socket.on("chat:seen", (data) => {
      const { messageId } = data || {};
      if (typeof messageId !== "string" || messageId.length > 100) return;
      relayToPeer("chat:seen", { messageId });
    });

    socket.on("chat:react", (data) => {
      const { messageId, emoji } = data || {};
      if (typeof messageId !== "string" || messageId.length > 100) return;
      if (emoji !== null && !REACTIONS.includes(emoji)) return;
      relayToPeer("chat:react", { messageId, emoji });
    });

    // Next Stranger
    socket.on("match:next", async () => {
      if (socket.data.matchingBusy) {
        socket.emit("match:waiting", {
          message: "Your matching request is being processed."
        });
        return;
      }

      socket.data.matchingBusy = true;

      try {
        await endCurrentMatch(
          io,
          socket,
          "stranger_left"
        );

        await findStranger(io, socket);

      } catch (error) {
        console.error("Next error:", error.message);

        socket.emit("match:error", {
          message: "Could not find another stranger."
        });

      } finally {
        socket.data.matchingBusy = false;
      }
    });

    // Disconnect
    socket.on("disconnect", async () => {
      // Stop heartbeat only when the socket disconnects.
      clearInterval(heartbeat);

      try {
        const result = await leaveMatch(socket.id);

        if (result.peerId) {
          const peerSocket = io.sockets.sockets.get(
            result.peerId
          );

          if (peerSocket) {
            if (result.roomId) {
              await peerSocket.leave(result.roomId);
            }

            peerSocket.emit("match:ended", {
              reason: "stranger_disconnected"
            });
          }
        }

        console.log("User disconnected:", socket.id);

      } catch (error) {
        console.error(
          "Disconnect cleanup:",
          error.message
        );
      }
    });
  });
}

module.exports = setupSocket;