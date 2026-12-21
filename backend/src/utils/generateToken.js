
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const generateToken = (user) => {
  return jwt.sign(
    {
      id: user._id.toString(),
      role: user.role
    },
    process.env.JWT_SECRET,
    {
      expiresIn: "7d",
      issuer: "stranger-chat",
      jwtid: crypto.randomUUID()
    }
  );
};

module.exports = generateToken;
