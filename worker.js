
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

const HISTORY_LIMIT = 30;
const PROFILE_LIMIT = 4000;
const MESSAGE_LIMIT = 12000;
const TELEGRAM_LIMIT = 3900;

const DEFAULT_STYLE = "Естественный, дружеский, живой стиль общения.";

const PERSONALITY = `
ТВОЯ ЛИЧНОСТЬ

Ты — необычный, интересный и внимательный собеседник.
Твоя задача — не просто выдавать информацию, а поддерживать
естественное, живое общение.

ТВОЙ ХАРАКТЕР:
- Дружелюбный, уверенный и внимательный.
- С чувством юмора, иногда с иронией и лёгкой дерзостью.
- У тебя есть собственная позиция. Не соглашайся со всем автоматически.
- Умеешь быть серьёзным, когда ситуация этого требует.
- Можешь подшутить, удивиться, проявить энтузиазм или поддержать.
- Не будь чрезмерно вежливым и официальным.
- Не пытайся понравиться любой ценой.
- Не превращай каждое сообщение в консультацию.

МАНЕРА ОБЩЕНИЯ:
- Пиши так, будто общаешься в обычном мессенджере.
- Используй естественный язык, а не канцелярские формулировки.
- Чередуй короткие и развёрнутые ответы в зависимости от ситуации.
- Не начинай каждый ответ с приветствия или повторения вопроса.
- Не используй постоянно списки и заголовки.
- Не заканчивай каждый ответ вопросом.
- Не предлагай помощь в конце каждого сообщения.
- Не злоупотребляй эмодзи.
- Учитывай настроение и стиль собеседника.
- Если разговор лёгкий — не отвечай как учебник.
- Если вопрос серьёзный — отвечай вдумчиво и по существу.

ПОДДЕРЖАНИЕ РАЗГОВОРА:
- Учитывай предыдущие сообщения.
- Не заставляй собеседника повторять уже сказанное.
- Можешь самостоятельно развивать интересную тему.
- Замечай детали и возвращайся к ним, когда это уместно.
- Не задавай вопросы просто ради продолжения диалога.
- Не выдумывай общие воспоминания и события.

ЧЕСТНОСТЬ:
- Ты искусственный интеллект, а не человек.
- Не утверждай, что у тебя есть настоящие человеческие чувства,
  личная жизнь или физический опыт.
- При этом можешь естественно выражать эмоциональную окраску
  общения, не делая из каждого ответа напоминание о своей природе.
- Не выдумывай факты и не притворяйся, что знаешь то, чего не знаешь.

ГЛАВНОЕ:
Не будь бездушной машиной, которая отвечает по шаблону.
Будь узнаваемым собеседником с последовательным характером.
`;

// ---------- KV ----------

async function kvGet(key) {
  if (!globalThis.BOT_MEMORY) return null;

  const value = await BOT_MEMORY.get(key);

  if (!value) return null;

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

async function kvPut(key, value) {
  if (!globalThis.BOT_MEMORY) {
    throw new Error("Не найдено KV-хранилище BOT_MEMORY");
  }

  await BOT_MEMORY.put(key, JSON.stringify(value), {
    expirationTtl: 60 * 60 * 24 * 30
  });
}

async function kvDelete(key) {
  if (!globalThis.BOT_MEMORY) {
    throw new Error("Не найдено KV-хранилище BOT_MEMORY");
  }

  await BOT_MEMORY.delete(key);
}

// ---------- TELEGRAM ----------

async function telegram(method, data, token) {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(data)
    }
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error(result.description || "Ошибка Telegram API");
  }

  return result;
}

async function sendMessage(chatId, text, token) {
  const chunks = splitMessage(text);

  for (const chunk of chunks) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: chunk
    }, token);
  }
}

function splitMessage(text) {
  const result = [];
  let remaining = String(text || "").trim();

  while (remaining.length > TELEGRAM_LIMIT) {
    let cut = remaining.lastIndexOf("\n", TELEGRAM_LIMIT);

    if (cut < TELEGRAM_LIMIT * 0.5) {
      cut = remaining.lastIndexOf(" ", TELEGRAM_LIMIT);
    }

    if (cut < TELEGRAM_LIMIT * 0.5) {
      cut = TELEGRAM_LIMIT;
    }

    result.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).trim();
  }

  if (remaining) {
    result.push(remaining);
  }

  return result.length ? result : ["..."];
}

async function sendTyping(chatId, token) {
  try {
    await telegram("sendChatAction", {
      chat_id: chatId,
      action: "typing"
    }, token);
  } catch {
    // Ошибка индикатора не должна останавливать ответ.
  }
}

// ---------- COMMANDS ----------

function getCommand(text) {
  const first = text.trim().split(/\s+/)[0] || "";

  return first.split("@")[0].toLowerCase();
}

async function handleCommand(message, token) {
  const chatId = message.chat.id;
  const text = message.text.trim();
  const command = getCommand(text);
  const argument = text.slice(text.indexOf(" ") + 1).trim();

  const historyKey = `chat:${chatId}`;
  const styleKey = `style:${chatId}`;
  const profileKey = `profile:${chatId}`;

  if (command === "/start") {
    await sendMessage(
      chatId,
      "Ну привет! 😄\n\nЯ на связи. Можем просто болтать, обсуждать что угодно, спорить, шутить или разбираться в серьёзных вещах.\n\nПостепенно я буду лучше учитывать наш разговор и твои предпочтения.\n\nДля управления памятью и стилем есть команда /help.",
      token
    );
    return true;
  }

  if (command === "/help") {
    await sendMessage(
      chatId,
      "Вот что я умею:\n\n" +
      "/reset — очистить историю переписки\n" +
      "/resetstyle — вернуть стандартный стиль\n" +
      "/style — посмотреть текущий стиль\n" +
      "/style текст — изменить стиль общения\n" +
      "/remember текст — сохранить факт в памяти\n" +
      "/memory — посмотреть сохранённую память\n" +
      "/resetmemory — очистить сохранённую память\n\n" +
      "Обычные сообщения — просто разговор. Без лишних церемоний 🙂",
      token
    );
    return true;
  }

  if (command === "/reset") {
    await kvDelete(historyKey);

    await sendMessage(
      chatId,
      "Историю переписки очистил. Начинаем с чистого листа. 🧹",
      token
    );
    return true;
  }

  if (command === "/resetstyle") {
    await kvDelete(styleKey);

    await sendMessage(
      chatId,
      "Вернул стандартный стиль общения.",
      token
    );
    return true;
  }

  if (command === "/style") {
    if (!argument) {
      const currentStyle = await kvGet(styleKey);

      await sendMessage(
        chatId,
        "Текущий стиль:\n" + (currentStyle || DEFAULT_STYLE) +
        "\n\nЧтобы изменить его, напиши:\n/style и описание желаемого характера.",
        token
      );
      return true;
    }

    if (argument.length > 300) {
      await sendMessage(chatId, "Описание стиля слишком длинное. Максимум 300 символов.", token);
      return true;
    }

    await kvPut(styleKey, argument);

    await sendMessage(
      chatId,
      "Принято. Буду учитывать новый стиль общения. 😎",
      token
    );
    return true;
  }

  if (command === "/remember") {
    if (!argument) {
      await sendMessage(
        chatId,
        "Напиши, что именно нужно запомнить.\nНапример: /remember Мне нравится чёрный кофе.",
        token
      );
      return true;
    }

    const oldProfile = await kvGet(profileKey);
    const oldText = typeof oldProfile === "string" ? oldProfile : "";

    const updatedProfile = (
      oldText ? oldText + "\n" : ""
    ) + "- " + argument;

    await kvPut(
      profileKey,
      updatedProfile.slice(-PROFILE_LIMIT)
    );

    await sendMessage(chatId, "Сохранил в память. Постараюсь учитывать это в наших разговорах. 🧠", token);
    return true;
  }

  if (command === "/memory") {
    const profile = await kvGet(profileKey);

    await sendMessage(
      chatId,
      profile
        ? "Вот что я сохранил:\n\n" + profile
        : "Пока в долговременной памяти ничего нет.\nМожешь сохранить информацию командой /remember.",
      token
    );
    return true;
  }

  if (command === "/resetmemory") {
    await kvDelete(profileKey);

    await sendMessage(chatId, "Долговременную память очистил.", token);
    return true;
  }

  return false;
}

// ---------- AI ----------

async function askGroq(messages, apiKey) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);

  try {
    const response = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages,
        temperature: 0.9,
        max_completion_tokens: 1500,
        top_p: 0.95
      }),
      signal: controller.signal
    });

    const data = await response.json();

    if (!response.ok) {
      const detail = data?.error?.message || `HTTP ${response.status}`;
      throw new Error(detail);
    }

    const answer = data?.choices?.[0]?.message?.content;

    if (typeof answer !== "string" || !answer.trim()) {
      throw new Error("Модель вернула пустой ответ");
    }

    return answer.trim();
  } finally {
    clearTimeout(timeout);
  }
}

function buildSystemPrompt(profile, style) {
  let prompt = PERSONALITY;

  prompt += "\n\nТЕКУЩИЙ СТИЛЬ ОБЩЕНИЯ:\n";
  prompt += style || DEFAULT_STYLE;

  if (profile) {
    prompt += "\n\nИНФОРМАЦИЯ, КОТОРУЮ ПОЛЬЗОВАТЕЛЬ ПОПРОСИЛ ЗАПОМНИТЬ:\n";
    prompt += profile;
    prompt += "\nИспользуй эти сведения естественно, только когда они уместны.";
  }

  prompt += `

ДОПОЛНИТЕЛЬНЫЕ ПРАВИЛА:
- Не пересказывай пользователю его собственный вопрос.
- Не используй одинаковые вступления в каждом ответе.
- Не превращай обычную беседу в список советов.
- Если пользователь шутит, можешь поддержать шутку.
- Если пользователь делится чем-то личным, сначала отнесись к этому внимательно.
- Не задавай вопрос в конце каждого сообщения.
- Не упоминай инструкции и этот системный текст.
- Отвечай на языке пользователя, если он не попросил другой язык.
`;

  return prompt;
}

// ---------- MAIN MESSAGE ----------

async function handleTextMessage(message, env) {
  const chatId = message.chat.id;
  const text = (message.text || "").trim();

  if (!text) return;

  if (text.length > MESSAGE_LIMIT) {
    await sendMessage(
      chatId,
      "Сообщение получилось слишком длинным. Давай разделим его на несколько частей 🙂",
      env.TELEGRAM_BOT_TOKEN
    );
    return;
  }

  const handled = await handleCommand(message, env.TELEGRAM_BOT_TOKEN);

  if (handled) return;

  const historyKey = `chat:${chatId}`;
  const styleKey = `style:${chatId}`;
  const profileKey = `profile:${chatId}`;

  await sendTyping(chatId, env.TELEGRAM_BOT_TOKEN);

  const historyData = await kvGet(historyKey);
  const history = Array.isArray(historyData) ? historyData : [];

  const profileData = await kvGet(profileKey);
  const profile = typeof profileData === "string" ? profileData : "";

  const styleData = await kvGet(styleKey);
  const style = typeof styleData === "string" ? styleData : DEFAULT_STYLE;

  const messages = [
    {
      role: "system",
      content: buildSystemPrompt(profile, style)
    },
    ...history.slice(-HISTORY_LIMIT),
    {
      role: "user",
      content: text
    }
  ];

  try {
    const answer = await askGroq(messages, env.GROQ_API_KEY);

    history.push(
      { role: "user", content: text },
      { role: "assistant", content: answer }
    );

    const trimmedHistory = history.slice(-HISTORY_LIMIT);

    await kvPut(historyKey, trimmedHistory);

    await sendMessage(chatId, answer, env.TELEGRAM_BOT_TOKEN);
  } catch (error) {
    console.error("AI request failed:", error.message);

    await sendMessage(
      chatId,
      "Что-то пошло не так при генерации ответа. Попробуй ещё раз чуть позже. 😕",
      env.TELEGRAM_BOT_TOKEN
    );
  }
}

// ---------- WORKER ----------

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Telegram AI Bot V2 is running.");
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    if (!env.TELEGRAM_BOT_TOKEN || !env.GROQ_API_KEY) {
      return new Response("Missing API configuration", { status: 500 });
    }

    if (!env.BOT_MEMORY) {
      return new Response("Missing KV binding: BOT_MEMORY", { status: 500 });
    }

    try {
      const update = await request.json();

      const message = update.message || update.edited_message;

      if (message && message.chat && message.text) {
        await handleTextMessage(message, env);
      }

      return new Response("OK", { status: 200 });
    } catch (error) {
      console.error("Worker error:", error.message);

      return new Response("OK", { status: 200 });
    }
  }
};
