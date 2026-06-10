// interviewPipeline.js
const OpenAI = require("openai");
const { toFile } = require("openai");
const { prisma } = require("./prisma");
const { pcm16ToWav } = require("./audioUtils");

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

/* ---------------- PROMPT ENGINEERING ---------------- */

function productMentioned(conversation, productKeywords) {
  const texts = [];
  for (const msg of conversation) {
    if (typeof msg === "object" && msg.role === "user") {
      texts.push(msg.content || "");
    } else if (typeof msg === "string") {
      texts.push(msg);
    }
  }
  const convoText = texts.join(" ").toLowerCase();
  return productKeywords.some(k => convoText.includes(k.toLowerCase()));
}

function buildBuyerSystemPrompt(buyerPersonality, conversation, salesContext) {
  const productKeywords = ["smartcrm", "crm", "sales"];
  const hasProductContext = productMentioned(conversation, productKeywords);

  let basePrompt = "";

  if (!hasProductContext) {
    basePrompt = `You are a buyer.
STRICT RULES:
- The sales rep has NOT introduced any product yet.
- DO NOT mention SmartCRM, CRM, or features. 
- Respond politely and ask the rep to explain the purpose of the call.
Buyer personality: ${buyerPersonality}`;
  } else {
    basePrompt = `You are a buyer evaluating a product.
Product info:
${salesContext}
Buyer personality: ${buyerPersonality}
RULES:
- Ask questions ONLY about what the sales rep has already said.
- Do NOT invent features.`;
  }

  return basePrompt;
}

/* ---------------- MAIN PIPELINE ---------------- */

// async function runInterviewPipeline({ audio, textInput, ws, conversation, buyerPersonality, salesContext, conversationId, senderId }) {
//   try {
//     let userText = textInput;

//     // 1️⃣ Handle Audio vs Text Input
//     if (audio) {
//       const wavBuffer = pcm16ToWav(audio, 16000);
//       const file = await toFile(wavBuffer, "audio.wav", { type: "audio/wav" });

//       const transcription = await openai.audio.transcriptions.create({
//         file: file,
//         model: "whisper-1",
//       });
//       userText = transcription.text;
//     }

//     await prisma.interviewMessage.create({
//       data: {
//         role: "assistant",
//         content: assistantText,
//         conversation_id: conversationId,
//         sender_id: null
//       },
//     });

//     if (audio) {
//       ws.send(JSON.stringify({ type: "user_text", data: userText }));
//     }

//     // Add current user text to conversation array so we can save it later
//     conversation.push({ role: "user", content: userText });

//     // 🚀 THE FIX: MEMORY CONTEXT INJECTION
//     // Extract everything except the latest message to build the transcript memory
//     const priorHistory = conversation.slice(0, -1)
//       .map(m => `${m.role === 'user' ? 'Sales Rep' : 'You (Buyer)'}: ${m.content}`)
//       .join("\n\n");

//     const historyContext = priorHistory.length > 0
//       ? `\n\n--- PREVIOUS CONVERSATION HISTORY ---\n${priorHistory}\n-----------------------------------\n\nINSTRUCTION: Review the past conversation above, but respond ONLY to the Sales Rep's latest message.`
//       : "";

//     const systemPrompt = buildBuyerSystemPrompt(buyerPersonality, conversation, salesContext) + historyContext;

//     // 🚀 We now only pass the system prompt and the SINGLE latest user message.
//     // This bypasses the multi-turn audio bug entirely!
//     const messages = [
//       { role: "system", content: systemPrompt },
//       { role: "user", content: userText }
//     ];

//     // 2️⃣ NATIVE MULTIMODAL STREAMING 
//     const stream = await openai.chat.completions.create({
//       model: "gpt-4o-audio-preview",
//       messages,
//       modalities: ["text", "audio"],
//       audio: { voice: "alloy", format: "pcm16" },
//       stream: true,
//     });

//     let assistantText = "";

//     // 3️⃣ Intercept both streams
//     for await (const chunk of stream) {
//       const delta = chunk.choices[0]?.delta;
//       if (!delta) continue;

//       const textDelta = delta.content || delta.audio?.transcript;
//       if (textDelta) {
//         assistantText += textDelta;
//         ws.send(JSON.stringify({ type: "assistant_text_delta", data: textDelta }));
//       }

//       if (delta.audio?.data) {
//         const audioBuffer = Buffer.from(delta.audio.data, 'base64');
//         if (ws.readyState === ws.OPEN) {
//           ws.send(audioBuffer, { binary: true });
//         }
//       }
//     }

//     if (ws.readyState === ws.OPEN) {
//       ws.send(JSON.stringify({ type: "assistant_stream_end" }));
//     }

//     await prisma.interviewMessage.create({
//       data: { role: "assistant", content: assistantText },
//     });

//     conversation.push({ role: "assistant", content: assistantText });

//   } catch (error) {
//     console.error("Pipeline Error:", error);
//     if (ws.readyState === ws.OPEN) {
//       ws.send(JSON.stringify({
//         type: "error",
//         message: "The AI encountered an error processing your request."
//       }));
//     }
//   }
// }
async function runInterviewPipeline({ audio, textInput, ws, conversation, buyerPersonality, salesContext, conversationId, senderId }) {
  try {
    let userText = textInput;

    // 1️⃣ Handle Audio vs Text Input
    if (audio) {
      const wavBuffer = pcm16ToWav(audio, 16000);
      const file = await toFile(wavBuffer, "audio.wav", { type: "audio/wav" });

      const transcription = await openai.audio.transcriptions.create({
        file: file,
        model: "whisper-1", 
      });
      userText = transcription.text;
    }

    // 🚀 INSERT #1: USER MESSAGE
    await prisma.interviewMessage.create({ 
      data: { 
        role: "user", 
        content: userText,
        conversation_id: conversationId,
        sender_id: senderId
      } 
    });
    
    if (audio && ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: "user_text", data: userText }));
    }

    // Add current user text to conversation array
    conversation.push({ role: "user", content: userText });

    // Memory Context Injection
    const priorHistory = conversation.slice(0, -1)
        .map(m => `${m.role === 'user' ? 'Sales Rep' : 'You (Buyer)'}: ${m.content}`)
        .join("\n\n");

    const historyContext = priorHistory.length > 0 
        ? `\n\n--- PREVIOUS CONVERSATION HISTORY ---\n${priorHistory}\n-----------------------------------\n\nINSTRUCTION: Review the past conversation above, but respond ONLY to the Sales Rep's latest message.` 
        : "";

    const systemPrompt = buildBuyerSystemPrompt(buyerPersonality, conversation, salesContext) + historyContext;

    const messages = [
        { role: "system", content: systemPrompt },
        { role: "user", content: userText } 
    ];

    // 2️⃣ NATIVE MULTIMODAL STREAMING 
    const stream = await openai.chat.completions.create({
      model: "gpt-4o-audio-preview", 
      messages,
      modalities: ["text", "audio"],
      audio: { voice: "alloy", format: "pcm16" }, 
      stream: true,
    });

    // 🚀 DECLARE assistantText HERE, BEFORE THE LOOP
    let assistantText = "";

    // 3️⃣ Intercept both streams
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      if (!delta) continue;

      const textDelta = delta.content || delta.audio?.transcript;
      if (textDelta) {
          assistantText += textDelta;
          if (ws.readyState === ws.OPEN) {
              ws.send(JSON.stringify({ type: "assistant_text_delta", data: textDelta }));
          }
      }

      if (delta.audio?.data) {
          const audioBuffer = Buffer.from(delta.audio.data, 'base64');
          if (ws.readyState === ws.OPEN) {
              ws.send(audioBuffer, { binary: true });
          }
      }
    }

    if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: "assistant_stream_end" }));
    }

    // 🚀 INSERT #2: ASSISTANT MESSAGE (AFTER stream finishes)
    await prisma.interviewMessage.create({
      data: { 
        role: "assistant", 
        content: assistantText,
        conversation_id: conversationId,
        sender_id: null // AI has no sender ID
      },
    });
    
    conversation.push({ role: "assistant", content: assistantText });

  } catch (error) {
    console.error("Pipeline Error:", error);
    if (ws && ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ 
            type: "error", 
            message: "The AI encountered an error processing your request." 
        }));
    }
  }
}

module.exports = { runInterviewPipeline };