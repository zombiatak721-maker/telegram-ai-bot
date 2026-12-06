
export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Telegram AI Bot is running!");
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    if (
      env.WEBHOOK_SECRET &&
      request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET
    ) {
      return new Response("Unauthorized", { status: 401 });
    }

    try {
      const update = await request.json();
      const message = update.message;
      
      if (!message || !message.text) {
        return new Response("OK");
      }

      const chatId = message.chat.id;
      const text = message.text;

      if (text === "/start") {
        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Привет! Я твой AI-помощник 🤖\n\nНапиши мне любой вопрос!"
        );
        return new Response("OK");
      }

      if (!env.OPENAI_API_KEY || !env.TELEGRAM_BOT_TOKEN) {
        throw new Error("Missing API configuration");
      }

      const aiResponse = await fetch(
        "https://api.openai.com/v1/responses",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: env.OPENAI_MODEL || "gpt-4.1-mini",
            instructions: "Ты полезный, дружелюбный AI-помощник. Отвечай на русском языке.",
            input: text
          })
        }
      );

      const data = await aiResponse.json();

      if (!aiResponse.ok) {
        throw new Error(data.error?.message || "OpenAI API error");
      }

      const answer =
        data.output_text ||
        data.output?.flatMap(item => item.content || [])
          .filter(item => item.type === "output_text")
          .map(item => item.text)
          .join("\n") ||
        "Не удалось получить ответ.";

      await sendTelegram(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        answer.slice(0, 4000)
      );

      return new Response("OK");

    } catch (error) {
      return new Response("Internal error", { status: 500 });
    }
  }
};

async function sendTelegram(token, chatId, text) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      chat_id: chatId,
      text: text
    })
  });
}
