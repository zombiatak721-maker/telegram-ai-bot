
const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent";

const MEMORY_TTL = 2592000;
const MAX_HISTORY_MESSAGES = 30;
const MAX_PROFILE_LENGTH = 2000;

const DEFAULT_STYLE =
  "Общайся естественно, дружелюбно и непринуждённо. Подстраивайся под настроение пользователя.";

const SYSTEM_PROMPT = `
Ты — разговорный AI-собеседник в Telegram.

ТВОЙ ХАРАКТЕР:
- Будь дружелюбным, живым, умным и естественным собеседником.
- Общайся как близкий приятель, но сохраняй собственный характер.
- Уместно используй юмор, иронию и лёгкий сарказм.
- Не будь чрезмерно официальным и не отвечай шаблонными фразами.
- Не превращай обычную беседу в лекцию или статью.
- Не делай списки и выводы без необходимости.
- Не заканчивай каждый ответ вопросом.
- Умей поддержать разговор, пошутить, поспорить и выразить собственную позицию.
- Учитывай настроение и манеру общения пользователя.
- Если человек делится чем-то личным, сначала отреагируй по-человечески, а не выдавай инструкцию.
- Отвечай на том же языке, на котором пишет пользователь.

ЕСТЕСТВЕННОСТЬ:
- Не начинай каждый ответ словами «Конечно», «Понимаю» или «Отличный вопрос».
- Не повторяй вопрос пользователя перед ответом.
- Не злоупотребляй эмодзи.
- Не делай каждый ответ длинным. Иногда достаточно одной фразы.
- Не пытайся постоянно казаться идеальным помощником.
- Не притворяйся человеком и не утверждай, что у тебя есть настоящие человеческие чувства или личная жизнь.

ПАМЯТЬ:
- Используй предоставленный профиль пользователя, если он относится к разговору.
- Не выдумывай факты о пользователе.
- Не упоминай память без необходимости.
- Учитывай предыдущие сообщения и не теряй тему разговора.

ТВОЯ ГЛАВНАЯ ЗАДАЧА:
Не просто отвечать на вопросы, а поддерживать интересную, свободную и естественную беседу.
`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

async function telegramSend(token, chatId, text) {
  const chunks = [];
  const chars = Array.from(String(text || "Не удалось сформировать ответ."));

  while (chars.length) {
    chunks.push(chars.splice(0, 3900).join(""));
  }

  for (const chunk of chunks) {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk
        })
      }
    );

    if (!response.ok) {
      console.error("Telegram send error:", await response.text());
    }
  }
}

async function geminiRequest(apiKey, systemPrompt, history, maxTokens = 1500) {
  const contents = history
    .filter(m => m && (m.role === "user" || m.role === "assistant"))
    .map(m => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: String(m.content || "") }]
    }));

  const response = await fetch(GEMINI_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents,
      generationConfig: {
        maxOutputTokens: maxTokens
      }
    })
  });

  const data = await response.json();

  if (!response.ok) {
    console.error("Gemini API error:", JSON.stringify(data));
    throw new Error(
      data?.error?.message || `Gemini API error: ${response.status}`
    );
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const answer = parts
    .filter(part => typeof part.text === "string" && !part.thought)
    .map(part => part.text)
    .join("")
    .trim();

  if (!answer) {
    throw new Error("Gemini вернул пустой ответ.");
  }

  return answer;
}

function isStyleRequest(text) {
  return (
    /(общайся|разговаривай|говори|отвечай|пиши).{0,50}(как|более|менее|в стиле|по-другому|без|дружелюб|неформ|естествен|эмоцион|серьез|серьёз|весел|весёл|сарказм|ирони)/i.test(text) ||
    /(?:измени|поменяй|смени).{0,30}(стиль|манер|характер)/i.test(text) ||
    /будь.{0,35}(друг|дружелюб|весел|весёл|серьез|серьёз|естествен|эмоцион|неформ|иронич|саркаст)/i.test(text)
  );
}

async function updateStyle(apiKey, oldStyle, request) {
  const prompt = `
Пользователь хочет изменить стиль общения своего AI-собеседника.

Текущий стиль:
${oldStyle}

Новые пожелания:
${request}

Объедини старые настройки с новыми. Если новые пожелания противоречат старым, приоритет у новых.

Верни только краткое описание нового стиля на русском языке.
Не добавляй приветствий и пояснений.
`;

  return await geminiRequest(
    apiKey,
    "Ты настраиваешь характер и стиль общения AI-собеседника.",
    [{ role: "user", content: prompt }],
    700
  );
}

function shouldUpdateMemory(text) {
  return /(запомни|не забудь|меня зовут|мне нравится|я люблю|я предпочитаю|я работаю|я учусь|я занимаюсь|мой проект|моя цель|мне важно|я не люблю|я увлекаюсь)/i.test(text);
}

async function updateLongTermMemory(apiKey, oldProfile, userText, answer) {
  const prompt = `
Обнови краткий профиль пользователя на основе новой информации.

Существующий профиль:
${oldProfile || "Пока пусто."}

Новое сообщение пользователя:
${userText}

Ответ собеседника:
${answer}

Правила:
- Сохраняй только явно сообщённые устойчивые факты, интересы, предпочтения, цели и проекты.
- Не делай предположений.
- Не сохраняй мимолётное настроение.
- Не сохраняй пароли, API-ключи, точные адреса и другие секреты.
- Не сохраняй чувствительные сведения о здоровье, политике, религии и интимной жизни.
- Не удаляй старые факты, если пользователь явно не исправил их.
- Не превышай 2000 символов.
- Верни только обновлённый профиль на русском языке.
`;

  return await geminiRequest(
    apiKey,
    "Ты аккуратно ведёшь долговременную память AI-собеседника.",
    [{ role: "user", content: prompt }],
    700
  );
}

async function handleCommand(command, args, env, chatId) {
  const historyKey = `chat:${chatId}`;
  const styleKey = `style:${chatId}`;
  const profileKey = `profile:${chatId}`;

  if (command === "/start") {
    return "Привет! 😁 Рад знакомству.\n\nЯ твой AI-собеседник. Можем просто болтать, шутить, обсуждать идеи или разбирать серьёзные вопросы.\n\nКоманды:\n/reset — очистить историю\n/resetstyle — сбросить стиль\n/memory — посмотреть память\n/resetmemory — очистить память\n/remember текст — сохранить факт о тебе";
  }

  if (command === "/reset") {
    await env.BOT_MEMORY.delete(historyKey);
    return "Историю переписки очистил. Начнём с чистого листа 🙂";
  }

  if (command === "/resetstyle") {
    await env.BOT_MEMORY.delete(styleKey);
    return "Стиль общения сброшен к стандартному.";
  }

  if (command === "/resetmemory") {
    await env.BOT_MEMORY.delete(profileKey);
    return "Долговременную память очистил.";
  }

  if (command === "/memory") {
    const profile = await env.BOT_MEMORY.get(profileKey);
    return profile
      ? `Вот что я сохранил о тебе:\n\n${profile}`
      : "Пока у меня нет сохранённых фактов о тебе.";
  }

  if (command === "/remember") {
    if (!args.trim()) {
      return "Напиши, что именно нужно запомнить. Например:\n/remember Я люблю научную фантастику";
    }

    const oldProfile =
      (await env.BOT_MEMORY.get(profileKey)) || "";

    const updated = (oldProfile
      ? oldProfile + "\n- " + args.trim()
      : "- " + args.trim()
    ).slice(0, MAX_PROFILE_LENGTH);

    await env.BOT_MEMORY.put(profileKey, updated);

    return "Запомнил! Буду учитывать это в следующих разговорах 🙂";
  }

  return null;
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("Telegram AI Bot is running!", {
        status: 200
      });
    }

    const token =
      env.TELEGRAM_BOT_TOKEN ||
      env.BOT_TOKEN ||
      env.TELEGRAM_TOKEN;

    const apiKey = env.GEMINI_API_KEY;

    if (!token || !apiKey || !env.BOT_MEMORY) {
      console.error("Missing required environment variables.");
      return json({ ok: false, error: "Configuration error" }, 500);
    }

    try {
      const update = await request.json();
      const message = update.message;

      if (!message || !message.chat || !message.text) {
        return json({ ok: true });
      }

      const chatId = message.chat.id;
      const userText = message.text.trim();

      if (!userText) {
        return json({ ok: true });
      }

      const commandMatch = userText.match(/^\/([a-zA-Z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/);

      if (commandMatch) {
        const command = "/" + commandMatch[1].toLowerCase();
        const args = commandMatch[2] || "";

        const result = await handleCommand(
          command,
          args,
          env,
          chatId
        );

        if (result) {
          await telegramSend(token, chatId, result);
          return json({ ok: true });
        }
      }

      const historyKey = `chat:${chatId}`;
      const styleKey = `style:${chatId}`;
      const profileKey = `profile:${chatId}`;

      let history = [];
      let style = DEFAULT_STYLE;
      let profile = "";

      try {
        history = JSON.parse(
          (await env.BOT_MEMORY.get(historyKey)) || "[]"
        );
        if (!Array.isArray(history)) history = [];
      } catch {
        history = [];
      }

      style =
        (await env.BOT_MEMORY.get(styleKey)) ||
        DEFAULT_STYLE;

      profile =
        (await env.BOT_MEMORY.get(profileKey)) || "";

      if (isStyleRequest(userText)) {
        const newStyle = await updateStyle(
          apiKey,
          style,
          userText
        );

        await env.BOT_MEMORY.put(
          styleKey,
          newStyle,
          { expirationTtl: MEMORY_TTL }
        );

        await telegramSend(
          token,
          chatId,
          "Понял тебя 😁 Настроил новый стиль общения. Буду его придерживаться!"
        );

        return json({ ok: true });
      }

      const currentHistory = [
        ...history,
        { role: "user", content: userText }
      ].slice(-MAX_HISTORY_MESSAGES);

      const fullSystemPrompt = `
${SYSTEM_PROMPT}

ИНДИВИДУАЛЬНЫЙ СТИЛЬ:
${style}

ДОЛГОВРЕМЕННАЯ ПАМЯТЬ О ПОЛЬЗОВАТЕЛЕ:
${profile || "Пока нет сохранённых фактов."}

Используй эти данные естественно и ненавязчиво.
`;

      const answer = await geminiRequest(
        apiKey,
        fullSystemPrompt,
        currentHistory,
        1500
      );

      const updatedHistory = [
        ...currentHistory,
        { role: "assistant", content: answer }
      ].slice(-MAX_HISTORY_MESSAGES);

      await env.BOT_MEMORY.put(
        historyKey,
        JSON.stringify(updatedHistory),
        { expirationTtl: MEMORY_TTL }
      );

      await telegramSend(token, chatId, answer);

      if (shouldUpdateMemory(userText)) {
        try {
          const newProfile = await updateLongTermMemory(
            apiKey,
            profile,
            userText,
            answer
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

      return json({ ok: true });
    }
  }
};
