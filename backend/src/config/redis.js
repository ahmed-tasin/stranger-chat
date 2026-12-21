
require("dotenv").config({
  path: require("path").resolve(__dirname, "../../.env")
});

const Redis = require("ioredis");

const REDIS_URL = process.env.REDIS_URL;

if (!REDIS_URL) {
  throw new Error("REDIS_URL is missing from backend/.env");
}

const redis = new Redis(REDIS_URL, {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  retryStrategy(times) {
    if (times > 10) return null;
    return Math.min(times * 500, 5000);
  }
});

redis.on("connect", () => {
  console.log("Redis connecting...");
});

redis.on("ready", () => {
  console.log("Redis connected successfully");
});

redis.on("error", (error) => {
  console.error("Redis error:", error.message);
});

module.exports = redis;
