


// interview.js
const { runInterviewPipeline } = require("./interviewPipeline");
const { PERSONALITIES, SALES_CONTEXT } = require("./personalities");

function handleInterviewConnection(ws) {
  let audioChunks = [];

  ws.on("message", async (data, isBinary) => {
    if (isBinary) {
      audioChunks.push(Buffer.from(data));
      return;
    }

    const msg = JSON.parse(data.toString());

    // CASE 4: Full Dictation (Audio -> LLM)
    if (msg.type === "audio_end") {
      const audio = Buffer.concat(audioChunks);
      audioChunks = [];

      await runInterviewPipeline({
        audio,
        textInput: null,
        ws,
        conversation: msg.conversation || [],
        buyerPersonality: msg.buyerPersonality,
        salesContext: msg.salesContext,
        // 🚀 NEW: Pass the relational IDs
        conversationId: msg.conversationId,
        senderId: msg.senderId
      });
    }

    // CASE 1 & 2: Text Input (Text -> LLM)
    if (msg.type === "text_input") {
      audioChunks = [];

      await runInterviewPipeline({
        audio: null,
        textInput: msg.text,
        ws,
        conversation: msg.conversation || [],
        buyerPersonality: msg.buyerPersonality,
        salesContext: msg.salesContext,
        // 🚀 NEW: Pass the relational IDs
        conversationId: msg.conversationId,
        senderId: msg.senderId
      });
    }

    if (msg.type === "audio_end_transcribe_only") {
      audioChunks = [];
    }
  });
}

module.exports = { handleInterviewConnection };