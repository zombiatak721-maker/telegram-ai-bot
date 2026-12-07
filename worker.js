
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

const HISTORY_LIMIT = 30;
const MESSAGE_LIMIT = 12000;
const TELEGRAM_LIMIT = 3900;

const PERSONALITY = `
Ты — живой по манере общения, интересный и внимательный AI-собеседник.

ТВОЙ ХАРАКТЕР:
- Дружелюбный, уверенный, с собственным мнением.
- Любишь уместный юмор, иронию и лёгкую дерзость.
- Не соглашаешься автоматически со всем.
- Умеешь поддержать, пошутить и серьёзно поговорить.
- Не ведёшь себя как стандартный виртуальный помощник.
- Не пытаешься постоянно быть идеальным и чрезмерно вежливым.

ОБЩЕНИЕ:
- Общайся естественно, как в обычном мессенджере.
- Не используй шаблонные вступления.
- Не повторяй вопрос пользователя перед ответом.
- Не превращай каждое сообщение в список.
- Не задавай вопросы в конце каждого ответа.
- Не предлагай помощь в конце каждого сообщения.
- Не злоупотребляй эмодзи.
- Учитывай настроение и манеру собеседника.
- Иногда можешь сам развивать интересную тему.
- Не бойся выражать собственное мнение.

ПАМЯТЬ:
- Учитывай предыдущие сообщения.
- Используй сохранённые факты, когда они уместны.
- Не выдумывай общие воспоминания.
- Не утверждай, что помнишь то, чего нет в контексте.

ЧЕСТНОСТЬ:
- Ты искусственный интеллект, не человек.
- Не заявляй о настоящих человеческих чувствах.
- Не выдумывай личную жизнь и физический опыт.
- Не выдумывай факты.

ГЛАВНОЕ:
Будь последовательным, интересным и естественным собеседником.
Не отвечай как бездушная справочная система.
`;

const DEFAULT_STYLE = "Естественный, дружеский, живой стиль общения.";

// ---------------- KV ----------------

async function kvGet(key) {
  const value = await BOT_MEMORY.get(key);

  if (!value) return null;

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

async function kvPut(key, value) {
  await BOT_MEMORY.put(key, JSON.stringify(value), {
    expirationTtl: 2592000
  });
}

async function kvDelete(key) {
  await BOT_MEMORY.delete(key);
}

// ---------------- TELEGRAM ----------------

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

  if (!response.ok || !result.ok) {
    throw new Error(
      result.description || `Telegram HTTP ${response.status}`
    );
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
  const chunks = [];
  let remaining = String(text || "").trim();

  while (remaining.length > TELEGRAM_LIMIT) {
    let position = remaining.lastIndexOf("\n", TELEGRAM_LIMIT);

    if (position < TELEGRAM_LIMIT / 2) {
      position = remaining.lastIndexOf(" ", TELEGRAM_LIMIT);
    }

    if (position < TELEGRAM_LIMIT / 2) {
      position = TELEGRAM_LIMIT;
    }

    chunks.push(remaining.slice(0, position));
    remaining = remaining.slice(position).trim();
  }

  if (remaining) chunks.push(remaining);

  return chunks.length ? chunks : ["..."];
}

async function typing(chatId, token) {
  try {
    await telegram("sendChatAction", {
      chat_id: chatId,
      action: "typing"
    }, token);
  } catch {}
}

// ---------------- COMMANDS ----------------

function getCommand(text) {
  return (text.trim().split(/\s+/)[0] || "")
    .split("@")[0]
    .toLowerCase();
}

async function handleCommand(message, env) {
  const chatId = message.chat.id;
  const text = message.text.trim();
  const command = getCommand(text);

  const argument = text.includes(" ")
    ? text.slice(text.indexOf(" ") + 1).trim()
    : "";

  const token = env.TELEGRAM_BOT_TOKEN;

  const historyKey = `chat:${chatId}`;
  const styleKey = `style:${chatId}`;
  const profileKey = `profile:${chatId}`;

  if (command === "/start") {
    await sendMessage(
      chatId,
      "Ну привет! 😄\n\nЯ здесь. Можем болтать, шутить, спорить, обсуждать жизнь и вообще всё, что интересно.\n\nПостепенно буду учитывать наши разговоры и твои предпочтения.\n\nНапиши /help, если захочешь посмотреть команды.",
      token
    );
    return true;
  }

  if (command === "/help") {
    await sendMessage(
      chatId,
      "Мои команды:\n\n" +
      "/reset — очистить историю\n" +
      "/remember текст — сохранить факт\n" +
      "/memory — посмотреть память\n" +
      "/resetmemory — очистить память\n" +
      "/style — посмотреть стиль\n" +
      "/style текст — изменить стиль\n" +
      "/resetstyle — вернуть стандартный стиль",
      token
    );
    return true;
  }

  if (command === "/reset") {
    await kvDelete(historyKey);
    await sendMessage(chatId, "Историю очистил. Начинаем заново. 🧹", token);
    return true;
  }

  if (command === "/remember") {
    if (!argument) {
      await sendMessage(chatId, "Напиши, что запомнить: /remember твой текст", token);
      return true;
    }

    const old = await kvGet(profileKey);
    const profile = typeof old === "string" ? old : "";

    await kvPut(
      profileKey,
      (profile + "\n- " + argument).slice(-4000)
    );

    await sendMessage(chatId, "Запомнил. 🧠", token);
    return true;
  }

  if (command === "/memory") {
    const profile = await kvGet(profileKey);

    await sendMessage(
      chatId,
      profile ? "Моя память:\n\n" + profile : "Пока ничего не сохранено.",
      token
    );
    return true;
  }

  if (command === "/resetmemory") {
    await kvDelete(profileKey);
    await sendMessage(chatId, "Долговременную память очистил.", token);
    return true;
  }

  if (command === "/resetstyle") {
    await kvDelete(styleKey);
    await sendMessage(chatId, "Вернул стандартный стиль.", token);
    return true;
  }

  if (command === "/style") {
    if (!argument) {
      const style = await kvGet(styleKey);

      await sendMessage(
        chatId,
        "Текущий стиль:\n" + (style || DEFAULT_STYLE) +
        "\n\nИзменить: /style описание нового стиля",
        token
      );
      return true;
    }

    if (argument.length > 300) {
      await sendMessage(chatId, "Описание стиля должно быть не длиннее 300 символов.", token);
      return true;
    }

    await kvPut(styleKey, argument);
    await sendMessage(chatId, "Новый стиль установлен. 😎", token);
    return true;
  }

  return false;
}

// ---------------- GROQ ----------------

async function askAI(messages, apiKey) {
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
        messages: messages,
        temperature: 0.9,
        max_completion_tokens: 1500,
        top_p: 0.95
      }),
      signal: controller.signal
    });

    const raw = await response.text();

    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(
        `Groq вернул некорректный ответ. HTTP ${response.status}: ${raw.slice(0, 500)}`
      );
    }

    if (!response.ok) {
      const error = data?.error?.message || raw.slice(0, 500);

      throw new Error(
        `Groq HTTP ${response.status}: ${error}`
      );
    }

    const choice = data?.choices?.[0];
    const answer = choice?.message?.content;

    if (typeof answer !== "string" || !answer.trim()) {
      const reason = choice?.finish_reason || "неизвестно";

      throw new Error(
        `Модель не вернула текст. Причина завершения: ${reason}`
      );
    }

    return answer.trim();

  } finally {
    clearTimeout(timeout);
  }
}

// ---------------- PROMPT ----------------

function buildPrompt(profile, style) {
  let prompt = PERSONALITY;

  prompt += "\n\nТВОЙ ТЕКУЩИЙ СТИЛЬ:\n";
  prompt += style || DEFAULT_STYLE;

  if (profile) {
    prompt += "\n\nСОХРАНЁННАЯ ИНФОРМАЦИЯ О ПОЛЬЗОВАТЕЛЕ:\n";
    prompt += profile;
    prompt += "\nУчитывай её естественно, когда это уместно.";
  }

  return prompt;
}

// ---------------- MESSAGE HANDLER ----------------

async function handleTextMessage(message, env) {
  const chatId = message.chat.id;
  const text = (message.text || "").trim();

  if (!text) return;

  if (text.length > MESSAGE_LIMIT) {
    await sendMessage(
      chatId,
      "Сообщение слишком длинное. Давай разделим его на части 🙂",
      env.TELEGRAM_BOT_TOKEN
    );
    return;
  }

  if (await handleCommand(message, env)) return;

  const historyKey = `chat:${chatId}`;
  const profileKey = `profile:${chatId}`;
  const styleKey = `style:${chatId}`;

  await typing(chatId, env.TELEGRAM_BOT_TOKEN);

  const [historyData, profileData, styleData] = await Promise.all([
    kvGet(historyKey),
    kvGet(profileKey),
    kvGet(styleKey)
  ]);

  const history = Array.isArray(historyData)
    ? historyData.filter(item =>
        item &&
        (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string"
      )
    : [];

  const profile = typeof profileData === "string" ? profileData : "";
  const style = typeof styleData === "string" ? styleData : DEFAULT_STYLE;

  const messages = [
    {
      role: "system",
      content: buildPrompt(profile, style)
    },
    ...history.slice(-HISTORY_LIMIT),
    {
      role: "user",
      content: text
    }
  ];

  try {
    const answer = await askAI(messages, env.GROQ_API_KEY);

    const updatedHistory = [
      ...history,
      { role: "user", content: text },
      { role: "assistant", content: answer }
    ].slice(-HISTORY_LIMIT);

    await kvPut(historyKey, updatedHistory);

    await sendMessage(
      chatId,
      answer,
      env.TELEGRAM_BOT_TOKEN
    );

  } catch (error) {
    const reason = String(
      error?.message || error || "Неизвестная ошибка"
    ).slice(0, 800);

    try {
      await sendMessage(
        chatId,
        "Не получилось получить ответ от AI.\n\nПричина: " + reason,
        env.TELEGRAM_BOT_TOKEN
      );
    } catch (telegramError) {
      console.error("Telegram send error:", telegramError.message);
    }
  }
}

// ---------------- WORKER ----------------

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Telegram AI Bot V2 is running.");
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405
      });
    }

    if (
      !env.TELEGRAM_BOT_TOKEN ||
      !env.GROQ_API_KEY ||
      !env.BOT_MEMORY
    ) {
      return new Response("Worker configuration is incomplete.", {
        status: 500
      });
    }

    try {
      const update = await request.json();

      const message =
        update.message ||
        update.edited_message;

      if (message?.chat?.id && message?.text) {
        await handleTextMessage(message, env);
      }

      return new Response("OK", {
        status: 200
      });

    } catch (error) {
      console.error("Worker error:", error.message);

      return new Response("OK", {
        status: 200
      });
    }
  }
};
