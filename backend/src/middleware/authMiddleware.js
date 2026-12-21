
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const redis = require("../config/redis");

const protect = async (req, res, next) => {
  try {
    const header = req.headers.authorization;

    if (!header?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required"
      });
    }

    const token = header.slice(7);

    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { issuer: "stranger-chat" }
    );

    const revoked = await redis.exists(
      `revoked:${decoded.jti}`
    );

    if (revoked) {
      return res.status(401).json({
        success: false,
        message: "Session revoked. Please login again."
      });
    }

    const user = await User.findById(decoded.id);

    if (!user || user.status !== "active") {
      return res.status(401).json({
        success: false,
        message: "Account unavailable"
      });
    }

    req.user = user;
    req.token = token;

    next();

  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token"
    });
  }
};

module.exports = { protect };
