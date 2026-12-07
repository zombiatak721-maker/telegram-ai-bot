
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

const HISTORY_LIMIT = 30;
const MESSAGE_LIMIT = 12000;
const TELEGRAM_LIMIT = 3900;

const PERSONALITY = `
Ты — интересный, естественный и внимательный AI-собеседник.

ХАРАКТЕР:
- Дружелюбный, уверенный, с собственным мнением.
- Любишь уместный юмор, иронию и лёгкую дерзость.
- Не соглашаешься автоматически со всем.
- Умеешь поддержать и серьёзно поговорить.
- Не ведёшь себя как стандартный помощник.

ОБЩЕНИЕ:
- Общайся естественно, как в обычном мессенджере.
- Не используй шаблонные вступления.
- Не повторяй вопрос пользователя.
- Не превращай каждое сообщение в список.
- Не задавай вопросы в конце каждого ответа.
- Не предлагай помощь в конце каждого сообщения.
- Учитывай настроение и манеру собеседника.
- Иногда можешь сам развивать интересную тему.
- Не бойся выражать собственное мнение.

ПАМЯТЬ:
- Учитывай предыдущие сообщения.
- Используй сохранённые факты, когда они уместны.
- Не выдумывай воспоминания.

ЧЕСТНОСТЬ:
- Ты искусственный интеллект, не человек.
- Не заявляй о настоящих человеческих чувствах.
- Не выдумывай факты и личный опыт.

Главное — будь последовательным, интересным и естественным собеседником.
`;

const DEFAULT_STYLE = "Естественный, дружеский, живой стиль общения.";

// ---------- KV ----------

async function kvGet(env, key) {
  const value = await env.BOT_MEMORY.get(key);

  if (!value) return null;

  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

async function kvPut(env, key, value) {
  await env.BOT_MEMORY.put(key, JSON.stringify(value), {
    expirationTtl: 2592000
  });
}

async function kvDelete(env, key) {
  await env.BOT_MEMORY.delete(key);
}

// ---------- TELEGRAM ----------

async function telegram(method, data, token) {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    }
  );

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error(result.description || `Telegram HTTP ${response.status}`);
  }

  return result;
}

async function sendMessage(chatId, text, token) {
  let remaining = String(text || "").trim();
  if (!remaining) remaining = "...";

  while (remaining.length > TELEGRAM_LIMIT) {
    let cut = remaining.lastIndexOf("\n", TELEGRAM_LIMIT);

    if (cut < TELEGRAM_LIMIT / 2) {
      cut = remaining.lastIndexOf(" ", TELEGRAM_LIMIT);
    }

    if (cut < TELEGRAM_LIMIT / 2) cut = TELEGRAM_LIMIT;

    await telegram("sendMessage", {
      chat_id: chatId,
      text: remaining.slice(0, cut)
    }, token);

    remaining = remaining.slice(cut).trim();
  }

  if (remaining) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: remaining
    }, token);
  }
}

async function typing(chatId, token) {
  try {
    await telegram("sendChatAction", {
      chat_id: chatId,
      action: "typing"
    }, token);
  } catch {}
}

// ---------- COMMANDS ----------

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
      "Ну привет! 😄\n\nЯ на связи. Можем болтать, шутить, спорить и обсуждать всё, что интересно.\n\nНапиши /help, чтобы посмотреть команды.",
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
    await kvDelete(env, historyKey);
    await sendMessage(chatId, "Историю очистил. Начинаем заново. 🧹", token);
    return true;
  }

  if (command === "/remember") {
    if (!argument) {
      await sendMessage(chatId, "Напиши: /remember и затем то, что нужно запомнить.", token);
      return true;
    }

    const old = await kvGet(env, profileKey);
    const profile = typeof old === "string" ? old : "";

    await kvPut(env, profileKey, (profile + "\n- " + argument).slice(-4000));

    await sendMessage(chatId, "Запомнил. 🧠", token);
    return true;
  }

  if (command === "/memory") {
    const profile = await kvGet(env, profileKey);

    await sendMessage(
      chatId,
      profile ? "Моя память:\n\n" + profile : "Пока ничего не сохранено.",
      token
    );
    return true;
  }

  if (command === "/resetmemory") {
    await kvDelete(env, profileKey);
    await sendMessage(chatId, "Долговременную память очистил.", token);
    return true;
  }

  if (command === "/resetstyle") {
    await kvDelete(env, styleKey);
    await sendMessage(chatId, "Вернул стандартный стиль.", token);
    return true;
  }

  if (command === "/style") {
    if (!argument) {
      const style = await kvGet(env, styleKey);

      await sendMessage(
        chatId,
        "Текущий стиль:\n" + (style || DEFAULT_STYLE) +
        "\n\nИзменить: /style описание нового стиля",
        token
      );
      return true;
    }

    if (argument.length > 300) {
      await sendMessage(chatId, "Описание стиля слишком длинное. Максимум 300 символов.", token);
      return true;
    }

    await kvPut(env, styleKey, argument);
    await sendMessage(chatId, "Новый стиль установлен. 😎", token);
    return true;
  }

  return false;
}

// ---------- AI ----------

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
        messages,
        max_completion_tokens: 1500
      }),
      signal: controller.signal
    });

    const raw = await response.text();

    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error(`Некорректный ответ Groq: HTTP ${response.status}`);
    }

    if (!response.ok) {
      throw new Error(
        `Groq HTTP ${response.status}: ${data?.error?.message || "Неизвестная ошибка"}`
      );
    }

    const answer = data?.choices?.[0]?.message?.content;

    if (typeof answer !== "string" || !answer.trim()) {
      throw new Error(
        `Groq вернул пустой ответ. Причина: ${data?.choices?.[0]?.finish_reason || "неизвестна"}`
      );
    }

    return answer.trim();

  } finally {
    clearTimeout(timeout);
  }
}

// ---------- PROMPT ----------

function buildPrompt(profile, style) {
  let prompt = PERSONALITY;

  prompt += "\n\nТВОЙ ТЕКУЩИЙ СТИЛЬ:\n";
  prompt += style || DEFAULT_STYLE;

  if (profile) {
    prompt += "\n\nСОХРАНЁННАЯ ИНФОРМАЦИЯ О ПОЛЬЗОВАТЕЛЕ:\n";
    prompt += profile;
    prompt += "\nУчитывай эти сведения естественно, когда они уместны.";
  }

  return prompt;
}

// ---------- MESSAGE HANDLER ----------

async function handleTextMessage(message, env) {
  const chatId = message.chat.id;
  const text = (message.text || "").trim();

  if (!text) return;

  if (text.length > MESSAGE_LIMIT) {
    await sendMessage(
      chatId,
      "Сообщение слишком длинное. Раздели его на несколько частей 🙂",
      env.TELEGRAM_BOT_TOKEN
    );
    return;
  }

  if (await handleCommand(message, env)) return;

  await typing(chatId, env.TELEGRAM_BOT_TOKEN);

  const historyKey = `chat:${chatId}`;

  // Память загружается через env.BOT_MEMORY.
  const [historyData, profileData, styleData] = await Promise.all([
    kvGet(env, historyKey),
    kvGet(env, `profile:${chatId}`),
    kvGet(env, `style:${chatId}`)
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

  const answer = await askAI(messages, env.GROQ_API_KEY);

  const updatedHistory = [
    ...history,
    { role: "user", content: text },
    { role: "assistant", content: answer }
  ].slice(-HISTORY_LIMIT);

  await kvPut(env, historyKey, updatedHistory);

  await sendMessage(chatId, answer, env.TELEGRAM_BOT_TOKEN);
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

    if (!env.TELEGRAM_BOT_TOKEN || !env.GROQ_API_KEY || !env.BOT_MEMORY) {
      return new Response("Worker configuration is incomplete.", { status: 500 });
    }

    let update;

    try {
      update = await request.json();
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    const message = update.message || update.edited_message;

    if (!message?.chat?.id || !message?.text) {
      return new Response("OK");
    }

    try {
      await handleTextMessage(message, env);
    } catch (error) {
      const reason = String(error?.message || error).slice(0, 900);

      try {
        await sendMessage(
          message.chat.id,
          "У меня возникла техническая ошибка.\n\nПричина: " + reason,
          env.TELEGRAM_BOT_TOKEN
        );
      } catch (telegramError) {
        console.error("Не удалось отправить ошибку:", telegramError.message);
      }

      console.error("Message processing error:", reason);
    }

    return new Response("OK");
  }
};
