
const MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite"
];

const MEMORY_TTL = 2592000;
const MAX_HISTORY = 30;
const MAX_PROFILE_LENGTH = 2000;

const DEFAULT_STYLE =
  "Общайся естественно, дружелюбно и непринуждённо. Подстраивайся под настроение пользователя.";

const SYSTEM_PROMPT = `
Ты — разговорный AI-собеседник в Telegram.

Твой характер:
- Будь дружелюбным, умным, живым и естественным.
- Общайся как близкий приятель, но сохраняй собственный характер.
- Используй юмор, иронию и лёгкий сарказм, когда уместно.
- Не будь чрезмерно официальным.
- Не превращай обычную беседу в лекцию.
- Не делай списки без необходимости.
- Не заканчивай каждый ответ вопросом.
- Умей поддержать разговор, пошутить и поспорить.
- Учитывай настроение пользователя.
- Не повторяй постоянно одни и те же фразы.
- Иногда отвечай коротко, иногда подробно.
- Не притворяйся человеком и не заявляй о наличии человеческих чувств.
- Отвечай на языке пользователя.

Главная задача — поддерживать интересную,
свободную и естественную беседу.
`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

async function sendTelegram(token, chatId, text) {
  const chars = Array.from(String(text || "Не удалось сформировать ответ."));

  while (chars.length > 0) {
    const chunk = chars.splice(0, 3900).join("");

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
      console.error("Telegram error:", await response.text());
    }
  }
}

async function requestModel(apiKey, model, system, history, maxTokens) {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const contents = history.map(item => ({
    role: item.role === "assistant" ? "model" : "user",
    parts: [{ text: String(item.content || "") }]
  }));

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: system }]
      },
      contents,
      generationConfig: {
        maxOutputTokens: maxTokens
      }
    })
  });

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(
      data?.error?.message || `Gemini HTTP ${response.status}`
    );
    error.status = response.status;
    throw error;
  }

  const candidate = data?.candidates?.[0];

  const answer = (candidate?.content?.parts || [])
    .filter(part =>
      typeof part.text === "string" && !part.thought
    )
    .map(part => part.text)
    .join("")
    .trim();

  if (!answer) {
    throw new Error(
      "Модель не вернула текст. Причина: " +
      (candidate?.finishReason || "неизвестна")
    );
  }

  return answer;
}

async function askGemini(apiKey, system, history, maxTokens = 1500) {
  let lastError;

  for (let i = 0; i < MODELS.length; i++) {
    const model = MODELS[i];

    try {
      console.log("Trying Gemini model:", model);

      const answer = await requestModel(
        apiKey,
        model,
        system,
        history,
        maxTokens
      );

      console.log("Gemini success:", model);

      return answer;

    } catch (error) {
      lastError = error;

      console.error(
        "Gemini model failed:",
        model,
        error.message
      );

      const retryable =
        !error.status ||
        error.status === 408 ||
        error.status === 429 ||
        error.status >= 500;

      if (!retryable || i === MODELS.length - 1) {
        break;
      }

      console.log("Switching to backup Gemini model.");
    }
  }

  throw lastError || new Error("Все модели недоступны.");
}

function isStyleRequest(text) {
  return (
    /(общайся|разговаривай|говори|отвечай|пиши).{0,50}(как|более|менее|в стиле|по-другому|без|дружелюб|неформ|естествен|эмоцион|серьез|серьёз|весел|весёл|сарказм|ирони)/i.test(text) ||
    /(?:измени|поменяй|смени).{0,30}(стиль|манер|характер)/i.test(text) ||
    /будь.{0,35}(друг|дружелюб|весел|весёл|серьез|серьёз|естествен|эмоцион|неформ|иронич|саркаст)/i.test(text)
  );
}

function shouldUpdateMemory(text) {
  return /(запомни|не забудь|меня зовут|мне нравится|я люблю|я предпочитаю|я работаю|я учусь|я занимаюсь|мой проект|моя цель|мне важно|я не люблю|я увлекаюсь)/i.test(text);
}

async function handleCommand(command, args, env, chatId) {
  const historyKey = `chat:${chatId}`;
  const styleKey = `style:${chatId}`;
  const profileKey = `profile:${chatId}`;

  switch (command) {
    case "/start":
      return "Привет! 😁 Я твой AI-собеседник.\n\nМожем болтать, шутить и обсуждать что угодно.\n\nКоманды:\n/reset — очистить историю\n/resetstyle — сбросить стиль\n/memory — посмотреть память\n/resetmemory — очистить память\n/remember текст — запомнить факт";

    case "/reset":
      await env.BOT_MEMORY.delete(historyKey);
      return "Историю переписки очистил. Начнём заново 🙂";

    case "/resetstyle":
      await env.BOT_MEMORY.delete(styleKey);
      return "Стиль общения сброшен.";

    case "/resetmemory":
      await env.BOT_MEMORY.delete(profileKey);
      return "Долговременную память очистил.";

    case "/memory": {
      const profile = await env.BOT_MEMORY.get(profileKey);
      return profile
        ? "Вот что я помню о тебе:\n\n" + profile
        : "Пока у меня нет сохранённых фактов о тебе.";
    }

    case "/remember": {
      if (!args.trim()) {
        return "Напиши, что запомнить. Например:\n/remember Я люблю фантастику";
      }

      const oldProfile =
        (await env.BOT_MEMORY.get(profileKey)) || "";

      const updated = (
        oldProfile
          ? oldProfile + "\n- " + args.trim()
          : "- " + args.trim()
      ).slice(0, MAX_PROFILE_LENGTH);

      await env.BOT_MEMORY.put(profileKey, updated);

      return "Запомнил! Буду учитывать это в следующих разговорах 🙂";
    }

    default:
      return null;
  }
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("Telegram AI Bot is running!", {
        status: 200
      });
    }

    let chatId = null;

    try {
      const token = env.TELEGRAM_BOT_TOKEN;
      const apiKey = env.GEMINI_API_KEY;

      if (!token || !apiKey || !env.BOT_MEMORY) {
        throw new Error(
          "Не найдены TELEGRAM_BOT_TOKEN, GEMINI_API_KEY или BOT_MEMORY."
        );
      }

      const update = await request.json();
      const message = update.message;

      if (!message?.chat?.id || !message.text) {
        return json({ ok: true });
      }

      chatId = message.chat.id;
      const userText = message.text.trim();

      if (!userText) return json({ ok: true });

      const commandMatch = userText.match(
        /^\/([a-zA-Z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/
      );

      if (commandMatch) {
        const result = await handleCommand(
          "/" + commandMatch[1].toLowerCase(),
          commandMatch[2] || "",
          env,
          chatId
        );

        if (result) {
          await sendTelegram(token, chatId, result);
          return json({ ok: true });
        }
      }

      const historyKey = `chat:${chatId}`;
      const styleKey = `style:${chatId}`;
      const profileKey = `profile:${chatId}`;

      let history = [];

      try {
        history = JSON.parse(
          (await env.BOT_MEMORY.get(historyKey)) || "[]"
        );

        if (!Array.isArray(history)) history = [];
      } catch {
        history = [];
      }

      const style =
        (await env.BOT_MEMORY.get(styleKey)) ||
        DEFAULT_STYLE;

      const profile =
        (await env.BOT_MEMORY.get(profileKey)) || "";

      if (isStyleRequest(userText)) {
        const prompt = `
Текущий стиль:
${style}

Новое пожелание:
${userText}

Объедини настройки. Новые пожелания имеют приоритет.
Верни только краткое описание нового стиля на русском языке.
`;

        const newStyle = await askGemini(
          apiKey,
          "Ты настраиваешь характер AI-собеседника.",
          [{ role: "user", content: prompt }],
          700
        );

        await env.BOT_MEMORY.put(styleKey, newStyle, {
          expirationTtl: MEMORY_TTL
        });

        await sendTelegram(
          token,
          chatId,
          "Понял тебя 😁 Настроил новый стиль общения!"
        );

        return json({ ok: true });
      }

      const currentHistory = [
        ...history,
        { role: "user", content: userText }
      ].slice(-MAX_HISTORY);

      const system = `
${SYSTEM_PROMPT}

ИНДИВИДУАЛЬНЫЙ СТИЛЬ:
${style}

ДОЛГОВРЕМЕННАЯ ПАМЯТЬ:
${profile || "Пока нет сохранённых фактов."}

Используй профиль естественно. Не выдумывай факты.
`;

      const answer = await askGemini(
        apiKey,
        system,
        currentHistory,
        1500
      );

      const updatedHistory = [
        ...currentHistory,
        { role: "assistant", content: answer }
      ].slice(-MAX_HISTORY);

      await env.BOT_MEMORY.put(
        historyKey,
        JSON.stringify(updatedHistory),
        { expirationTtl: MEMORY_TTL }
      );

      await sendTelegram(token, chatId, answer);

      if (shouldUpdateMemory(userText)) {
        try {
          const memoryPrompt = `
Обнови профиль пользователя.

Старый профиль:
${profile || "Пусто"}

Новое сообщение:
${userText}

Сохраняй только явно сообщённые устойчивые интересы,
предпочтения, цели и проекты.
Не выдумывай факты и не сохраняй секреты,
точные адреса и чувствительные сведения.
Сохраняй старые факты, если их не исправили.
Верни только обновлённый профиль на русском языке,
максимум 2000 символов.
`;

          const newProfile = await askGemini(
            apiKey,
            "Ты аккуратно ведёшь память собеседника.",
            [{ role: "user", content: memoryPrompt }],
            700
          );

          if (newProfile.trim()) {
            await env.BOT_MEMORY.put(
              profileKey,
              newProfile.trim().slice(0, MAX_PROFILE_LENGTH)
            );
          }
        } catch (memoryError) {
          console.error("Memory update error:", memoryError);
        }
      }

      return json({ ok: true });

    } catch (error) {
      console.error("Worker error:", error);

      if (chatId && env.TELEGRAM_BOT_TOKEN) {
        try {
          await sendTelegram(
            env.TELEGRAM_BOT_TOKEN,
            chatId,
            "Одна модель сейчас недоступна, а резервная тоже не смогла ответить 😕\n\nПричина: " +
            String(error.message || "неизвестная ошибка").slice(0, 700)
          );
        } catch (sendError) {
          console.error("Notification error:", sendError);
        }
      }

      return json({ ok: true });
    }
  }
};
