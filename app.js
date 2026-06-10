//app.js

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const path = require("path");
const fs = require("fs");

const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");

const { json, urlencoded } = require("body-parser");

const userOperations = require("./src/server/Dao/usersDao.js");

const app = express();

// Add this right before your multer storage configuration
const uploadDir = path.join(__dirname, "./server/uploads/");

// Automatically create the folder if it doesn't exist
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + "-" + file.originalname);
  },
});

const upload = multer({ storage: storage });



// ==========================================
// CORS CONFIG
// ==========================================

const corsOptions = {
  origin: "http://localhost:5173",
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "accesstoken"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.set("port", process.env.PORT || 3000);


// ==========================================
// SECURITY
// ==========================================

app.use(helmet());
app.use(cookieParser());


// ==========================================
// BODY PARSER
// ==========================================

app.use(json());
app.use(urlencoded({ extended: true }));


// ==========================================
// STATIC FILES
// ==========================================

app.use(express.static(path.join(__dirname, "public")));


// ==========================================
// RATE LIMIT
// ==========================================

const dataLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: "Rate limit exceeded" },
});

app.use("/api/", dataLimiter);


// ==========================================
// AUTH MIDDLEWARE (FIXED)
// ==========================================

const { cookieDecoder } = require("./src/middleware/cookieDecoder.js");

// ==========================================
// ROUTES
// ==========================================

app.post("/api/login", userOperations.userLogin);

// ==========================================
// USER CRUD ROUTES (Admin Only)
// ==========================================

// Add these to your routes section in app.js
// Add these to your app.js under USER CRUD ROUTES
app.get("/api/getUsers", cookieDecoder, userOperations.getUsers);
app.post("/api/createUser", cookieDecoder, userOperations.createUser);
app.put("/api/updateUser/:id", cookieDecoder, userOperations.updateUser);
app.delete("/api/deleteUser/:id", cookieDecoder, userOperations.deleteUser);


app.post("/api/createConversation", cookieDecoder, userOperations.createConversation);
app.get("/api/getConversations", cookieDecoder, userOperations.getConversations);
app.get("/api/getConversationMessages/:conversationId", cookieDecoder, userOperations.getConversationMessages);

app.put("/api/updateConversation/:id", cookieDecoder, userOperations.updateConversation);
app.delete("/api/deleteConversation/:id", cookieDecoder, userOperations.deleteConversation);

app.get("/api/getPersonalities", cookieDecoder, userOperations.getPersonalities);
app.get("/api/getInterviews", cookieDecoder, userOperations.getInterviews);

// POST route using your configured 'upload' variable
app.post("/api/createInterview", cookieDecoder, upload.single("file"), userOperations.createInterview);

app.put("/api/updateInterview/:id", cookieDecoder, upload.single("file"), userOperations.updateInterview);
app.delete("/api/deleteInterview/:id", cookieDecoder, userOperations.deleteInterview);

app.get("/api/getInterviewAssignments/:id", cookieDecoder, userOperations.getInterviewAssignments);
app.put("/api/updateInterviewAssignments/:id", cookieDecoder, userOperations.updateInterviewAssignments);


app.get("/api/getInterviewsForUsers", cookieDecoder, userOperations.getInterviewsForUsers);

// ==========================================
// LIVE INTERVIEW CHAT ROUTES
// ==========================================
app.get("/api/getUserInterviews", cookieDecoder, userOperations.getUserInterviews);
app.post("/api/startInterviewSession", cookieDecoder, userOperations.startInterviewSession);

app.get("/api/health", userOperations.healthCheck);


// ==========================================
// BASIC ROUTES
// ==========================================

app.get("/health", (req, res) => {
  res.json({ ok: true });
});

app.get("/", (req, res) => {
  res.json({ message: "Backend running" });
});


// ==========================================
// GLOBAL ERROR HANDLER
// ==========================================

app.use((err, req, res, next) => {

  console.error(err);

  res.status(err.status || 500).json({
    success: false,
    message: err.message || "Internal Server Error",
  });

});


module.exports = app;

// const http = require("http");
// const { WebSocketServer } = require("ws");

// // Create HTTP server from Express app
// const server = http.createServer(app);

// // Initialize WebSocket Server on the same port
// const wss = new WebSocketServer({ server });

// wss.on("connection", (ws) => {
//   console.log("New WebSocket connection established");
//   // Route the connection to our new handler in usersDao.js
//   userOperations.handleWebSocketConnection(ws);
// });

// const PORT = app.get("port");
// server.listen(PORT, () => {
//   console.log(`Server running on http://localhost:${PORT}`);
// });

// module.exports = server;