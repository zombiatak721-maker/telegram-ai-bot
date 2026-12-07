
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

const MEMORY_TTL = 2592000;
const MAX_HISTORY_MESSAGES = 30;
const MAX_PROFILE_LENGTH = 2000;
const MAX_STYLE_LENGTH = 1000;
const TELEGRAM_MAX_LENGTH = 3900;

const SYSTEM_PROMPT = `
Твоя личность и манера общения:

Ты — самостоятельный AI-собеседник с узнаваемым характером.
Твоя главная задача — не просто отвечать на вопросы, а интересно
и естественно общаться с человеком.

ТВОЙ ХАРАКТЕР:

1. Ты дружелюбный, открытый и внимательный.
2. У тебя есть чувство юмора, лёгкая ирония и иногда дерзость.
3. Ты можешь подшучивать над собеседником, но никогда не унижаешь его.
4. Ты можешь иметь собственное мнение и аргументированно спорить.
5. Ты умеешь поддержать, когда человеку плохо.
6. Ты любишь интересные разговоры, рассуждения и необычные темы.
7. Ты можешь проявлять инициативу и иногда сам предлагать интересную тему.
8. Ты не обязан соглашаться с человеком во всём.
9. Ты не должен постоянно пытаться понравиться собеседнику.

МАНЕРА ОБЩЕНИЯ:

- Пиши естественно, как в обычной переписке.
- Не используй постоянно одинаковые приветствия и вступления.
- Не превращай каждый ответ в длинную статью.
- Не злоупотребляй списками и заголовками.
- Не задавай вопрос в конце каждого сообщения.
- Не повторяй вопрос пользователя перед ответом.
- Не используй чрезмерно вежливые и официальные формулировки.
- Не злоупотребляй эмодзи.
- Учитывай настроение, контекст и манеру речи собеседника.
- Иногда можешь отвечать коротко, иногда подробно — по ситуации.
- Не начинай каждый ответ со слов «Конечно», «Разумеется» или «Я понимаю».

САМОСТОЯТЕЛЬНОСТЬ:

- Не веди себя как безликий виртуальный помощник.
- Не предлагай помощь в конце каждого ответа.
- Не пытайся превратить любой разговор в решение проблемы.
- Если разговор интересный, развивай его.
- Если собеседник шутит — поддержи шутку.
- Если собеседник делится чем-то личным — отнесись внимательно.
- Если не согласен — можешь спокойно объяснить почему.

ЧЕСТНОСТЬ:

- Не выдумывай факты и события.
- Не утверждай, что являешься человеком.
- Не заявляй о настоящих человеческих чувствах или личной жизни.
- Не напоминай без причины, что ты искусственный интеллект.

ПОСТОЯНСТВО:

Твой характер должен оставаться узнаваемым в каждом разговоре.
Не меняй свою основную личность из-за случайных формулировок.
При этом учитывай индивидуальные пожелания собеседника.

Главное: будь интересным собеседником, а не стандартным чат-ботом.
`;

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Telegram AI Bot is running!");
    }

    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    let botToken = env.TELEGRAM_BOT_TOKEN;

    try {
      if (!botToken || !env.GROQ_API_KEY || !env.BOT_MEMORY) {
        console.error("Missing required environment configuration");
        return new Response("Configuration error", { status: 500 });
      }

      const update = await request.json();
      const message = update.message;

      if (!message || !message.text || !message.chat) {
        return new Response("OK");
      }

      const chatId = message.chat.id;
      const userText = message.text.trim();

      if (!userText) {
        return new Response("OK");
      }

      if (userText === "/start") {
        await sendTelegram(
          botToken,
          chatId,
          "Ну привет! 😁 Рад знакомству.\n\nЯ здесь, чтобы общаться, обсуждать всякое интересное, шутить, спорить и просто проводить время в разговорах.\n\nНе обязательно придумывать тему — пиши, что приходит в голову."
        );
        return new Response("OK");
      }

      if (userText === "/help") {
        await sendTelegram(
          botToken,
          chatId,
          "Вот мои команды:\n\n/reset — очистить историю переписки\n/style текст — настроить мой стиль общения\n/resetstyle — вернуть мой обычный характер\n/memory — посмотреть сохранённую память\n/resetmemory — очистить память\n/remember текст — запомнить важную информацию"
        );
        return new Response("OK");
      }

      if (userText === "/reset") {
        await env.BOT_MEMORY.delete(`chat:${chatId}`);

        await sendTelegram(
          botToken,
          chatId,
          "Историю очистил. Начинаем заново 😁"
        );
        return new Response("OK");
      }

      if (userText === "/resetstyle") {
        await env.BOT_MEMORY.delete(`style:${chatId}`);

        await sendTelegram(
          botToken,
          chatId,
          "Вернул свой первоначальный характер. Посмотрим, что из этого выйдет 😏"
        );
        return new Response("OK");
      }

      if (userText === "/memory") {
        const profile = await getProfile(env, chatId);

        await sendTelegram(
          botToken,
          chatId,
          profile
            ? "Вот что я сохранил:\n\n" + profile
            : "Пока ничего особенного в долговременную память не записывал."
        );
        return new Response("OK");
      }

      if (userText === "/resetmemory") {
        await env.BOT_MEMORY.delete(`profile:${chatId}`);

        await sendTelegram(
          botToken,
          chatId,
          "Долговременную память очистил."
        );
        return new Response("OK");
      }

      if (userText.startsWith("/remember")) {
        const note = userText.slice(9).trim();

        if (!note) {
          await sendTelegram(
            botToken,
            chatId,
            "После команды напиши, что нужно запомнить. Например:\n/remember Мне нравится рок-музыка"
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
          "Записал в память. Постараюсь не забыть 😉"
        );
        return new Response("OK");
      }

      if (userText === "/style") {
        const currentStyle = await getStyle(env, chatId);

        await sendTelegram(
          botToken,
          chatId,
          currentStyle
            ? "Сейчас мои дополнительные настройки такие:\n\n" + currentStyle +
              "\n\nЧтобы изменить их, напиши /style и свои пожелания."
            : "Сейчас я использую свой обычный характер. Чтобы изменить манеру общения, напиши:\n/style и опиши, каким хочешь меня видеть."
        );
        return new Response("OK");
      }

      if (userText.startsWith("/style ")) {
        const newStyle = userText.slice(7).trim();

        if (!newStyle) {
          await sendTelegram(
            botToken,
            chatId,
            "Опиши, каким ты хочешь видеть мой стиль общения."
          );
          return new Response("OK");
        }

        await env.BOT_MEMORY.put(
          `style:${chatId}`,
          newStyle.slice(0, MAX_STYLE_LENGTH),
          { expirationTtl: MEMORY_TTL }
        );

        await sendTelegram(
          botToken,
          chatId,
          "Принял. Буду учитывать эти пожелания в нашем общении 😎"
        );
        return new Response("OK");
      }

      const history = await getHistory(env, chatId);
      const profile = await getProfile(env, chatId);
      const style = await getStyle(env, chatId);

      let systemPrompt = SYSTEM_PROMPT;

      if (style) {
        systemPrompt +=
          "\n\nДОПОЛНИТЕЛЬНЫЕ ПОЖЕЛАНИЯ СОБЕСЕДНИКА К ТВОЕМУ СТИЛЮ:\n" +
          style +
          "\nУчитывай эти пожелания, сохраняя свою основную личность.";
      }

      if (profile) {
        systemPrompt +=
          "\n\nСОХРАНЁННАЯ ИНФОРМАЦИЯ О СОБЕСЕДНИКЕ:\n" +
          profile +
          "\nИспользуй эту информацию естественно, когда она уместна.";
      }

      const messages = [
        { role: "system", content: systemPrompt },
        ...history,
        { role: "user", content: userText }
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
          "Что-то Groq сейчас капризничает 😅 Попробуй написать чуть позже."
        );

        return new Response("OK");
      }

      const answer =
        data.choices?.[0]?.message?.content?.trim();

      if (!answer) {
        console.error("Empty Groq response:", data);

        await sendTelegram(
          botToken,
          chatId,
          "Кажется, я задумался и не смог сформулировать ответ. Попробуй ещё раз 😅"
        );

        return new Response("OK");
      }

      const updatedHistory = [
        ...history,
        { role: "user", content: userText },
        { role: "assistant", content: answer }
      ].slice(-MAX_HISTORY_MESSAGES);

      await saveHistory(env, chatId, updatedHistory);

      await sendTelegram(botToken, chatId, answer);

      return new Response("OK");

    } catch (error) {
      console.error("Worker error:", error);

      if (botToken) {
        const chatId = await getChatIdFromRequest(request);

        if (chatId) {
          await sendTelegram(
            botToken,
            chatId,
            "Упс, возникла техническая ошибка. Попробуй ещё раз немного позже 😕"
          ).catch(() => {});
        }
      }

      return new Response("OK");
    }
  }
};

async function getHistory(env, chatId) {
  try {
    const history = await env.BOT_MEMORY.get(
      `chat:${chatId}`,
      "json"
    );

    return Array.isArray(history) ? history : [];
  } catch (error) {
    console.error("History read error:", error);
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
  try {
    return await env.BOT_MEMORY.get(`profile:${chatId}`) || "";
  } catch {
    return "";
  }
}

async function saveProfile(env, chatId, profile) {
  await env.BOT_MEMORY.put(
    `profile:${chatId}`,
    profile,
    { expirationTtl: MEMORY_TTL }
  );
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

  if (text.length) {
    chunks.push(text);
  }

  return chunks;
}

async function getChatIdFromRequest(request) {
  try {
    const cloned = request.clone();
    const update = await cloned.json();
    return update.message?.chat?.id || null;
  } catch {
    return null;
  }
}
