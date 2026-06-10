require("dotenv").config();
const jwt = require("jsonwebtoken");

exports.cookieDecoder = (req, res, next) => {
  // Check for 'accesstoken' OR standard 'authorization' header
  const token = req.headers.accesstoken || req.headers['authorization'] || req.query.token;

  if (!token) {
    console.log("No token found in headers:", req.headers); // Debugging line
    return res.status(400).json({ message: "Missing or invalid authorization" });
  }

  try {
    // If the token comes in as "Bearer <token>", split it
    const cleanToken = token.startsWith("Bearer ") ? token.split(" ")[1] : token;
    console.log("req.body:", req.body);
    const userDetails = jwt.verify(cleanToken, process.env.SECRET_KEY);
    req.headers.userDetails = userDetails;
    next();

  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ message: "Token has expired" });
    }
    console.error("Token verification error:", err); // Debugging line
    return res.status(400).json({ message: "Invalid token" });

  }
};

