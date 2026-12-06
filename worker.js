
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Telegram AI Bot is running!");
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    let chatId = null;

    try {
      if (!env.TELEGRAM_BOT_TOKEN) {
        console.error("Missing TELEGRAM_BOT_TOKEN secret");
        return new Response("Configuration error", { status: 200 });
      }

      const update = await request.json();
      const message = update.message || update.edited_message;

      if (!message || !message.text || !message.chat) {
        return new Response("OK");
      }

      chatId = message.chat.id;
      const userText = message.text.trim();

      if (userText === "/start") {
        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Привет! Я снова на связи 🤖\n\nНапиши мне любой вопрос!"
        );
        return new Response("OK");
      }

      if (!env.GROQ_API_KEY) {
        throw new Error("Missing GROQ_API_KEY secret");
      }

      const groqResponse = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          messages: [
            {
              role: "system",
              content: "Ты полезный, дружелюбный AI-помощник. Отвечай на русском языке."
            },
            {
              role: "user",
              content: userText
            }
          ],
          max_completion_tokens: 1024
        })
      });

      const groqData = await groqResponse.json().catch(() => ({}));

      if (!groqResponse.ok) {
        const apiMessage =
          groqData.error?.message ||
          `Groq API returned HTTP ${groqResponse.status}`;
        console.error("Groq API error:", groqResponse.status, apiMessage);
        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Не удалось получить ответ от AI-сервиса. Попробуй ещё раз чуть позже."
        );
        return new Response("OK");
      }

      const answer = groqData.choices?.[0]?.message?.content?.trim();

      if (!answer) {
        console.error("Groq returned an empty answer");
        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "AI-сервис вернул пустой ответ. Попробуй задать вопрос ещё раз."
        );
        return new Response("OK");
      }

      await sendTelegram(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        answer.slice(0, 4000)
      );

      return new Response("OK");
    } catch (error) {
      console.error("Bot processing error:", error?.stack || error?.message || String(error));

      if (chatId !== null && env.TELEGRAM_BOT_TOKEN) {
        try {
          await sendTelegram(
            env.TELEGRAM_BOT_TOKEN,
            chatId,
            "Извини, сейчас возникла техническая ошибка. Попробуй ещё раз немного позже."
          );
        } catch (telegramError) {
          console.error("Telegram error notification failed:", telegramError?.message || String(telegramError));
        }
      }

      return new Response("OK");
    }
  }
};

async function sendTelegram(token, chatId, text) {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      chat_id: chatId,
      text
    })
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.ok === false) {
    throw new Error(
      result.description || `Telegram sendMessage returned HTTP ${response.status}`
    );
  }
}
