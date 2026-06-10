// // index.js
// require("dotenv").config();
// const express = require("express");
// const http = require("http");
// const { setupWebSocket } = require("./wsServer");

// const app = express();
// app.use(express.json());

// app.get("/health", (req, res) => {
//   res.json({ ok: true });
// });

// const server = http.createServer(app);

// // attach ws to same server
// setupWebSocket(server);

// server.listen(3001, () => {
//   console.log("Server running on http://localhost:3001");
// });


// require("dotenv").config();

// const http = require("http");
// const app = require("../app");
// const { setupWebSocket } = require("./wsServer");

// const PORT = process.env.PORT || 3000;

// const server = http.createServer(app);

// setupWebSocket(server);

// server.listen(PORT, () => {
//   console.log(`Server running on http://localhost:${PORT}`);
// });


require("dotenv").config();

const http = require("http");
const { WebSocketServer } = require("ws");

// Adjust these paths if your folder structure is slightly different!
const app = require("../app"); 
const userOperations = require("./server/Dao/usersDao.js");

const PORT = process.env.PORT || 3000;

// Create HTTP server from the Express app
const server = http.createServer(app);

// Attach WebSocket Server to the exact same HTTP server
const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  console.log("New WebSocket connection established");
  // Route the connection to our new handler in usersDao.js
  userOperations.handleWebSocketConnection(ws);
});

// Start the unified server
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});