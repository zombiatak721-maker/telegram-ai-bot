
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
        throw new Error("Missing TELEGRAM_BOT_TOKEN");
      }

      if (!env.GROQ_API_KEY) {
        throw new Error("Missing GROQ_API_KEY");
      }

      if (!env.BOT_MEMORY) {
        throw new Error("Missing BOT_MEMORY KV binding");
      }

      const update = await request.json();
      const message = update.message || update.edited_message;

      if (!message || !message.text || !message.chat) {
        return new Response("OK");
      }

      chatId = message.chat.id;
      const userText = message.text.trim();
      const styleRequest =
  /(?:общайся|разговаривай|говори|будь|отвечай)\s+(?:со мной\s+)?(?:как|более|менее|в стиле|по-другому|не так|без|максимально|чуть|немного)/i.test(userText);

if (styleRequest) {
  const stylePrompt = await fetch(GROQ_URL, {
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
          content: "Ты определяешь персональный стиль общения AI-собеседника. По просьбе пользователя сформулируй новую настройку стиля одним коротким предложением. Сохраняй все пожелания пользователя. Не добавляй ничего от себя."
        },
        {
          role: "user",
          content: userText
        }
      ],
      max_completion_tokens: 150
    })
  });

  const styleData = await stylePrompt.json();
  const newStyle = styleData.choices?.[0]?.message?.content?.trim();

  if (newStyle) {
    await env.BOT_MEMORY.put(styleKey, newStyle);
    await sendTelegram(
      env.TELEGRAM_BOT_TOKEN,
      chatId,
      "Понял! Меняю стиль общения. 😎\n\nТеперь: " + newStyle
    );
    return new Response("OK");
  }
}
      const styleKey = `style:${chatId}`;
      const savedStyle = await env.BOT_MEMORY.get(styleKey);
      const userStyle = savedStyle || "Общайся естественно и дружелюбно, подстраиваясь под пользователя.";

      if (userText === "/start") {
        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Привет! Я снова на связи 🤖\n\nТеперь я могу запоминать нашу переписку. Напиши мне любой вопрос!"
        );
        return new Response("OK");
      }

      if (userText === "/reset") {
        await env.BOT_MEMORY.delete(memoryKey);

        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Память нашей переписки очищена 🧹"
        );

        return new Response("OK");
      }

      // Загружаем предыдущую переписку
      let history = [];

      const savedMemory = await env.BOT_MEMORY.get(memoryKey);

      if (savedMemory) {
        try {
          history = JSON.parse(savedMemory);
          if (!Array.isArray(history)) history = [];
        } catch {
          history = [];
        }
      }

      // Отправляем Groq историю и новое сообщение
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
              content:
  "Ты умный и естественный собеседник. " +
  "Текущий стиль общения с пользователем: " + userStyle + " " +
  "Строго учитывай этот стиль во всех ответах. " +
  "Подстраивай длину и тон ответов под ситуацию. " +
  "Поддерживай беседу, понимай юмор и не отвечай шаблонно. " +
  "Учитывай предыдущую переписку и помни факты о пользователе. " +
  "Отвечай на языке пользователя."
            },
            ...history,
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
        console.error("Groq API error:", groqData);
        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Не удалось получить ответ от AI-сервиса. Попробуй ещё раз."
        );
        return new Response("OK");
      }

      const answer =
        groqData.choices?.[0]?.message?.content?.trim();

      if (!answer) {
        throw new Error("Groq returned an empty answer");
      }

      // Сохраняем вопрос и ответ в память
      history.push(
        { role: "user", content: userText },
        { role: "assistant", content: answer }
      );

      // Храним последние 20 сообщений
      history = history.slice(-20);

      await env.BOT_MEMORY.put(
        memoryKey,
        JSON.stringify(history),
        { expirationTtl: 2592000 }
      );

      await sendTelegram(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        answer.slice(0, 4000)
      );

      return new Response("OK");

    } catch (error) {
      console.error(
        "Bot processing error:",
        error?.stack || error?.message || String(error)
      );

      if (chatId !== null && env.TELEGRAM_BOT_TOKEN) {
        try {
          await sendTelegram(
            env.TELEGRAM_BOT_TOKEN,
            chatId,
            "Извини, возникла техническая ошибка. Попробуй ещё раз."
          );
        } catch (telegramError) {
          console.error("Telegram error:", telegramError);
        }
      }

      return new Response("OK");
    }
  }
};

async function sendTelegram(token, chatId, text) {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        chat_id: chatId,
        text
      })
    }
  );

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.ok === false) {
    throw new Error(
      result.description ||
      `Telegram returned HTTP ${response.status}`
    );
  }
}
