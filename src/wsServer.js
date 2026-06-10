// wsServer.js

const { WebSocketServer } = require("ws");
const { handleInterviewConnection } = require("./interview");

function setupWebSocket(server) {
  const wss = new WebSocketServer({ server });

  wss.on("connection", (ws) => {
    console.log("WebSocket connected");
    handleInterviewConnection(ws);
  });
}

module.exports = { setupWebSocket };
