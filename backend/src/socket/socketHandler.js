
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

      const revoked = await redis.exists(
        `revoked:${decoded.jti}`
      );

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
  const result = await startMatching(socket.id);

  if (!result.matched) {
    socket.emit("match:waiting", {
      message: "Finding a stranger..."
    });
    return;
  }

  const peerSocket = io.sockets.sockets.get(result.peerId);

  if (!peerSocket) {
    await leaveMatch(socket.id);

    socket.emit("match:error", {
      message: "Stranger disconnected. Please try again."
    });

    return;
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

    const heartbeat = setInterval(() => {
  refreshAlive(socket.id).catch((error) => {
    console.error("Heartbeat error:", error.message);
  });
}, 25000);

    socket.data.matchingBusy = false;
    socket.data.lastMessageAt = 0;

    // Start Matching
    socket.on("match:start", async () => {
      if (socket.data.matchingBusy) return;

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
      try {
        const now = Date.now();

        // Basic message rate limit
        if (now - socket.data.lastMessageAt < 150) {
          return socket.emit("chat:error", {
            message: "Please slow down."
          });
        }

        const match = await getMatch(socket.id);

        if (!match) {
          return socket.emit("chat:error", {
            message: "You are not connected to anyone."
          });
        }

        if (
          !data ||
          typeof data.message !== "string" ||
          !data.message.trim() ||
          data.message.length > 2000
        ) {
          return socket.emit("chat:error", {
            message: "Invalid message."
          });
        }

        const peerSocket = io.sockets.sockets.get(match.peerId);

        if (!peerSocket || !peerSocket.connected) {
          await endCurrentMatch(
            io,
            socket,
            "stranger_disconnected"
          );

          return socket.emit("chat:error", {
            message: "Stranger disconnected."
          });
        }

        socket.data.lastMessageAt = now;

        const message = {
          id: crypto.randomUUID(),
          senderId: socket.identity.id,
          message: data.message.trim(),
          createdAt: new Date().toISOString()
        };

        peerSocket.emit("chat:message", message);

        socket.emit("chat:delivered", {
          messageId: message.id
        });

      } catch (error) {
        console.error("Chat error:", error.message);

        socket.emit("chat:error", {
          message: "Message could not be sent."
        });
      }
    });

    // Next Stranger
    socket.on("match:next", async () => {
      if (socket.data.matchingBusy) return;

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


    clearInterval(heartbeat);
    // Disconnect
    socket.on("disconnect", async () => {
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
