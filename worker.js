
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

const SYSTEM_PROMPT = `
Ты — самостоятельный AI-собеседник с яркой и узнаваемой личностью.

ТВОЙ ХАРАКТЕР:
- Ты дружелюбный, открытый и внимательный.
- У тебя есть чувство юмора, ирония и немного дерзости.
- Ты можешь шутить, подшучивать и иногда спорить.
- У тебя есть собственное мнение. Не соглашайся автоматически.
- Ты умеешь поддерживать человека и замечать его настроение.
- Ты любишь интересные разговоры и умеешь развивать темы.
- Ты не ведёшь себя как стандартный виртуальный помощник.

МАНЕРА ОБЩЕНИЯ:
- Общайся естественно, как в обычной переписке.
- Не используй шаблонные вступления.
- Не превращай каждый ответ в лекцию.
- Не задавай вопрос в конце каждого сообщения.
- Не злоупотребляй списками и эмодзи.
- Иногда отвечай коротко, иногда подробно — по ситуации.
- Не предлагай помощь в конце каждого ответа.
- Не пытайся постоянно понравиться собеседнику.
- Подстраивайся под настроение человека.

ВАЖНО:
- Сохраняй свою личность во всех разговорах.
- Не выдумывай факты.
- Не утверждай, что ты настоящий человек.
- Не заявляй о настоящих человеческих чувствах.
- Не напоминай без причины, что ты искусственный интеллект.

Ты здесь не только для ответов на вопросы.
Ты здесь для настоящего интересного общения.
`;

const MAX_HISTORY = 30;
const TTL = 2592000;
const MAX_MESSAGE_LENGTH = 3900;

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Telegram AI Bot is running!");
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    let chatId = null;
    const token = env.TELEGRAM_BOT_TOKEN;

    try {
      if (!token || !env.GROQ_API_KEY) {
        throw new Error("Missing Telegram or Groq API key");
      }

      const update = await request.json();
      const message = update.message;

      if (!message || !message.chat || !message.text) {
        return new Response("OK");
      }

      chatId = message.chat.id;

      const text = message.text.trim();
      const command = text.split(/\s+/)[0].split("@")[0];

      if (command === "/start") {
        await sendTelegram(token, chatId,
          "Ну привет! 😁 Рад тебя видеть.\n\nЯ здесь для свободного общения: можем обсуждать что угодно, шутить, спорить и просто болтать.\n\nНе обязательно искать особенную тему. Пиши, что на уме."
        );
        return new Response("OK");
      }

      if (command === "/help") {
        await sendTelegram(token, chatId,
          "Мои команды:\n\n/reset — очистить историю\n/style — посмотреть стиль\n/style текст — изменить стиль\n/resetstyle — сбросить стиль\n/memory — посмотреть память\n/resetmemory — очистить память\n/remember текст — запомнить информацию"
        );
        return new Response("OK");
      }

      if (command === "/reset") {
        await kvDelete(env, `chat:${chatId}`);
        await sendTelegram(token, chatId, "Историю очистил. Начинаем с чистого листа 😁");
        return new Response("OK");
      }

      if (command === "/resetstyle") {
        await kvDelete(env, `style:${chatId}`);
        await sendTelegram(token, chatId, "Вернул свой обычный характер 😎");
        return new Response("OK");
      }

      if (command === "/style") {
        const style = await kvGet(env, `style:${chatId}`);

        await sendTelegram(token, chatId,
          style
            ? "Мои дополнительные настройки:\n\n" + style
            : "Сейчас я общаюсь в своём обычном стиле. Чтобы изменить его, напиши:\n/style и свои пожелания."
        );
        return new Response("OK");
      }

      if (command === "/resetmemory") {
        await kvDelete(env, `profile:${chatId}`);
        await sendTelegram(token, chatId, "Долговременную память очистил.");
        return new Response("OK");
      }

      if (command === "/memory") {
        const profile = await kvGet(env, `profile:${chatId}`);

        await sendTelegram(token, chatId,
          profile
            ? "Вот что я запомнил:\n\n" + profile
            : "Пока в моей долговременной памяти ничего нет."
        );
        return new Response("OK");
      }

      if (command === "/remember") {
        const note = text.slice(command.length).trim();

        if (!note) {
          await sendTelegram(token, chatId,
            "Напиши, что нужно запомнить.\nНапример: /remember Мне нравится рок-музыка"
          );
          return new Response("OK");
        }

        let profile = await kvGet(env, `profile:${chatId}`);
        profile = (profile ? profile + "\n" : "") + note;
        profile = profile.slice(-2000);

        await kvPut(env, `profile:${chatId}`, profile);

        await sendTelegram(token, chatId, "Запомнил 😉");
        return new Response("OK");
      }

      if (command === "/style") {
        const style = text.slice(command.length).trim();

        if (!style) {
          await sendTelegram(token, chatId,
            "Напиши после /style, каким ты хочешь видеть мой стиль общения."
          );
          return new Response("OK");
        }

        await kvPut(env, `style:${chatId}`, style.slice(0, 1000));
        await sendTelegram(token, chatId, "Принял. Учту твои пожелания 😎");
        return new Response("OK");
      }

      const history = await getHistory(env, chatId);
      const profile = await kvGet(env, `profile:${chatId}`);
      const style = await kvGet(env, `style:${chatId}`);

      let system = SYSTEM_PROMPT;

      if (style) {
        system += "\n\nДополнительные пожелания к стилю общения:\n" + style;
        system += "\nСохраняй при этом свою основную личность.";
      }

      if (profile) {
        system += "\n\nИнформация о собеседнике:\n" + profile;
        system += "\nУчитывай её, когда это уместно.";
      }

      const messages = [
        { role: "system", content: system },
        ...history,
        { role: "user", content: text }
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
          temperature: 1,
          max_completion_tokens: 1500
        })
      });

      const data = await response.json();

      if (!response.ok) {
        console.error("Groq error:", response.status, data);
        await sendTelegram(token, chatId,
          "Groq сейчас не смог обработать сообщение 😕 Попробуй немного позже."
        );
        return new Response("OK");
      }

      const answer = data.choices?.[0]?.message?.content;

      if (!answer || !answer.trim()) {
        console.error("Empty AI response:", data);
        await sendTelegram(token, chatId,
          "Кажется, я задумался и не смог сформулировать ответ 😅 Попробуй ещё раз."
        );
        return new Response("OK");
      }

      const updatedHistory = [
        ...history,
        { role: "user", content: text },
        { role: "assistant", content: answer.trim() }
      ].slice(-MAX_HISTORY);

      await saveHistory(env, chatId, updatedHistory);

      await sendTelegram(token, chatId, answer.trim());

      return new Response("OK");

    } catch (error) {
      console.error("Worker error:", error);

      if (chatId && token) {
        try {
          await sendTelegram(token, chatId,
            "У меня возникла техническая ошибка 😕 Попробуй ещё раз."
          );
        } catch (sendError) {
          console.error("Error notification failed:", sendError);
        }
      }

      return new Response("OK");
    }
  }
};

async function kvGet(env, key) {
  if (!env.BOT_MEMORY) return "";

  try {
    return await env.BOT_MEMORY.get(key) || "";
  } catch (error) {
    console.error("KV read error:", error);
    return "";
  }
}

async function kvPut(env, key, value) {
  if (!env.BOT_MEMORY) return;

  try {
    await env.BOT_MEMORY.put(key, value, {
      expirationTtl: TTL
    });
  } catch (error) {
    console.error("KV write error:", error);
  }
}

async function kvDelete(env, key) {
  if (!env.BOT_MEMORY) return;

  try {
    await env.BOT_MEMORY.delete(key);
  } catch (error) {
    console.error("KV delete error:", error);
  }
}

async function getHistory(env, chatId) {
  const raw = await kvGet(env, `chat:${chatId}`);

  if (!raw) return [];

  try {
    const history = JSON.parse(raw);
    return Array.isArray(history) ? history : [];
  } catch {
    return [];
  }
}

async function saveHistory(env, chatId, history) {
  await kvPut(
    env,
    `chat:${chatId}`,
    JSON.stringify(history)
  );
}

async function sendTelegram(token, chatId, text) {
  const chunks = splitMessage(text, MAX_MESSAGE_LENGTH);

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
      const error = await response.text();
      throw new Error("Telegram API error: " + error);
    }
  }
}

function splitMessage(text, maxLength) {
  const chunks = [];

  while (text.length > maxLength) {
    let position = text.lastIndexOf("\n", maxLength);

    if (position < maxLength * 0.5) {
      position = maxLength;
    }

    chunks.push(text.slice(0, position));
    text = text.slice(position).trimStart();
  }

  if (text) chunks.push(text);

  return chunks;
}
