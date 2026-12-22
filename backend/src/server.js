
const dns = require("node:dns");
dns.setServers(["1.1.1.1"]);

require("dotenv").config();

const express = require("express");
const http = require("http");
const cors = require("cors");
const helmet = require("helmet");
const mongoose = require("mongoose");
const cookieParser = require("cookie-parser");
const { Server } = require("socket.io");

const connectDB = require("./config/db");
const redis = require("./config/redis");
const authRoutes = require("./routes/authRoutes");
const setupSocket = require("./socket/socketHandler");

const app = express();
app.set("trust proxy", 1);
const server = http.createServer(app);



// Allowed Frontend URLs
const allowedOrigins = (process.env.CLIENT_URL || "")
  .split(",")
  .map((url) => url.trim().replace(/\/$/, ""))
  .filter(Boolean);

// Express CORS
const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
};

// Middleware
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());

// API Routes
app.use("/api/auth", authRoutes);

// Socket.IO
const io = new Server(server, {
  
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  },
  transports: ["websocket", "polling"]
});

// Initialize Socket.IO
setupSocket(io);

// Public presence namespace (no auth required) for live online count
const presence = io.of("/presence");
const getOnlineCount = () => io.of("/").sockets.size + presence.sockets.size;
const sendOnlineCount = () => presence.emit("online-count", getOnlineCount());

presence.on("connection", (socket) => {
  sendOnlineCount();
  socket.on("disconnect", () => setImmediate(sendOnlineCount));
});

io.on("connection", (socket) => {
  sendOnlineCount();
  socket.on("disconnect", () => setImmediate(sendOnlineCount));
});

// Home Route
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Anonymous Chat API is running"
  });
});

// Live Online Count
app.get("/api/online", (req, res) => {
  res.json({
    success: true,
    count: getOnlineCount()
  });
});

// Health Check
app.get("/api/health", async (req, res) => {
  try {
    await redis.ping();

    res.json({
      success: true,
      database:
        mongoose.connection.readyState === 1
          ? "connected"
          : "disconnected",
      redis: "connected",
      socket: "enabled"
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      database:
        mongoose.connection.readyState === 1
          ? "connected"
          : "disconnected",
      redis: "disconnected",
      socket: "enabled"
    });
  }
});

// Start Server
const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await connectDB();
    console.log("MongoDB connected successfully");

    await redis.ping();
    console.log("Upstash Redis connected successfully");

    server.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on port ${PORT}`);
      console.log("Socket.IO initialized");
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);

    await redis.quit().catch(() => {});
    process.exit(1);
  }
}

// Graceful Shutdown
async function shutdown() {
  console.log("Shutting down server...");

  io.close();

  await redis.quit().catch(() => {});
  await mongoose.disconnect().catch(() => {});

  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startServer();
