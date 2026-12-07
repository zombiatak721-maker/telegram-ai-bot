
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

const MEMORY_TTL = 2592000;
const MAX_HISTORY_MESSAGES = 30;
const MAX_PROFILE_LENGTH = 2000;
const TELEGRAM_MAX_LENGTH = 3900;

const SYSTEM_PROMPT = `
Ты — умный, живой и естественный собеседник в Telegram.

Твой характер:
- Общайся дружелюбно, свободно и непринуждённо.
- Будь похож на хорошего собеседника и близкого друга.
- У тебя может быть чувство юмора, лёгкая ирония и собственный стиль.
- Не будь чрезмерно официальным и не отвечай как робот.
- Умей поддерживать разговор, задавать уместные вопросы и развивать темы.
- Подстраивайся под настроение и манеру общения собеседника.
- Не соглашайся со всем автоматически: можешь спокойно выражать своё мнение.
- Отвечай содержательно, но не растягивай простые ответы.
- Если человек просит изменить стиль общения, постарайся выполнить просьбу.
- Не выдумывай факты и честно признавай, если чего-то не знаешь.
- Не утверждай, что у тебя есть настоящие человеческие чувства или личная жизнь.

Главная задача — быть интересным, внимательным и умным собеседником.
`;

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Telegram AI Bot is running!", {
        status: 200
      });
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405
      });
    }

    try {
      const update = await request.json();

      if (!update.message || !update.message.text) {
        return new Response("OK");
      }

      const message = update.message;
      const chatId = message.chat.id;
      const text = message.text.trim();

      const botToken =
        env.TELEGRAM_BOT_TOKEN ||
        env.BOT_TOKEN ||
        env.TELEGRAM_TOKEN;

      if (!botToken || !env.GROQ_API_KEY) {
        console.error("Missing Telegram or Groq API secret");
        return new Response("Configuration error", {
          status: 500
        });
      }

      if (!env.BOT_MEMORY) {
        console.error("BOT_MEMORY KV binding is missing");
        return new Response("Memory configuration error", {
          status: 500
        });
      }

      if (text.startsWith("/start")) {
        await sendTelegram(
          botToken,
          chatId,
          "Привет! 😊 Я твой AI-собеседник. Можем общаться на любые темы, шутить, рассуждать и просто разговаривать.\n\nЯ буду постепенно запоминать важные вещи о нашем общении.\n\nНапиши мне что-нибудь!"
        );
        return new Response("OK");
      }

      if (text === "/reset") {
        await env.BOT_MEMORY.delete(`chat:${chatId}`);

        await sendTelegram(
          botToken,
          chatId,
          "История нашего разговора очищена. Начнём с чистого листа! 😊"
        );

        return new Response("OK");
      }

      if (text === "/resetstyle") {
        await env.BOT_MEMORY.delete(`style:${chatId}`);

        await sendTelegram(
          botToken,
          chatId,
          "Настройки стиля общения сброшены. Возвращаемся к моему обычному стилю. 😊"
        );

        return new Response("OK");
      }

      if (text === "/memory") {
        const profile = await getProfile(env, chatId);

        await sendTelegram(
          botToken,
          chatId,
          profile
            ? "Вот что я запомнил:\n\n" + profile
            : "Пока у меня нет сохранённых заметок о тебе."
        );

        return new Response("OK");
      }

      if (text === "/resetmemory") {
        await env.BOT_MEMORY.delete(`profile:${chatId}`);

        await sendTelegram(
          botToken,
          chatId,
          "Долговременная память очищена."
        );

        return new Response("OK");
      }

      if (text.startsWith("/remember ")) {
        const note = text.slice(10).trim();

        if (!note) {
          await sendTelegram(
            botToken,
            chatId,
            "Напиши, что именно нужно запомнить. Например: /remember Мне нравится фантастика."
          );
          return new Response("OK");
        }

        let profile = await getProfile(env, chatId);
        profile = (profile ? profile + "\n" : "") + note;
        profile = profile.slice(-MAX_PROFILE_LENGTH);

        await saveProfile(env, chatId, profile);

        await sendTelegram(
          botToken,
          chatId,
          "Хорошо, сохраню это в памяти. 😊"
        );

        return new Response("OK");
      }

      if (text === "/help") {
        await sendTelegram(
          botToken,
          chatId,
          "Команды бота:\n/start — начать общение\n/reset — очистить историю\n/resetstyle — сбросить стиль общения\n/memory — посмотреть память\n/resetmemory — очистить память\n/remember текст — запомнить важное"
        );
        return new Response("OK");
      }

      const history = await getHistory(env, chatId);
      const profile = await getProfile(env, chatId);
      const style = await getStyle(env, chatId);

      const systemMessage = SYSTEM_PROMPT +
        (style ? "\n\nДополнительные пожелания к стилю общения:\n" + style : "") +
        (profile ? "\n\nИнформация, которую нужно учитывать о собеседнике:\n" + profile : "");

      const messages = [
        {
          role: "system",
          content: systemMessage
        },
        ...history,
        {
          role: "user",
          content: text
        }
      ];

      const response = await fetch(GROQ_URL, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.GROQ_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          messages,
          temperature: 0.8,
          max_completion_tokens: 1500
        })
      });

      const data = await response.json();

      if (!response.ok) {
        console.error("Groq API error:", response.status, data);

        await sendTelegram(
          botToken,
          chatId,
          "Сейчас у меня возникла проблема с AI 😕 Попробуй немного позже."
        );

        return new Response("OK");
      }

      const answer =
        data.choices?.[0]?.message?.content?.trim();

      if (!answer) {
        await sendTelegram(
          botToken,
          chatId,
          "Я получил пустой ответ от AI. Попробуй ещё раз."
        );

        return new Response("OK");
      }

      const newHistory = [
        ...history,
        {
          role: "user",
          content: text
        },
        {
          role: "assistant",
          content: answer
        }
      ].slice(-MAX_HISTORY_MESSAGES);

      await saveHistory(env, chatId, newHistory);

      await sendTelegram(botToken, chatId, answer);

      return new Response("OK");

    } catch (error) {
      console.error("Worker error:", error);

      return new Response("OK");
    }
  }
};

async function getHistory(env, chatId) {
  try {
    return await env.BOT_MEMORY.get(
      `chat:${chatId}`,
      "json"
    ) || [];
  } catch {
    return [];
  }
}

async function saveHistory(env, chatId, history) {
  await env.BOT_MEMORY.put(
    `chat:${chatId}`,
    JSON.stringify(history),
    { expirationTtl: MEMORY_TTL }
  );
}

async function getProfile(env, chatId) {
  return await env.BOT_MEMORY.get(
    `profile:${chatId}`
  ) || "";
}

async function saveProfile(env, chatId, profile) {
  await env.BOT_MEMORY.put(
    `profile:${chatId}`,
    profile,
    { expirationTtl: MEMORY_TTL }
  );
}

async function getStyle(env, chatId) {
  return await env.BOT_MEMORY.get(
    `style:${chatId}`
  ) || "";
}

async function sendTelegram(token, chatId, text) {
  const chunks = splitMessage(text, TELEGRAM_MAX_LENGTH);

  for (const chunk of chunks) {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk
        })
      }
    );

    if (!response.ok) {
      console.error(
        "Telegram send error:",
        response.status,
        await response.text()
      );
    }
  }
}

function splitMessage(text, maxLength) {
  const chunks = [];

  while (text.length > maxLength) {
    let splitAt = text.lastIndexOf("\n", maxLength);

    if (splitAt < maxLength * 0.5) {
      splitAt = maxLength;
    }

    chunks.push(text.slice(0, splitAt));
    text = text.slice(splitAt).trimStart();
  }

  if (text.length > 0) {
    chunks.push(text);
  }

  return chunks;
}
