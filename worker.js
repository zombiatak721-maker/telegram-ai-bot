
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";

const DEFAULT_STYLE =
  "Общайся естественно, дружелюбно и непринуждённо. Подстраивайся под настроение пользователя.";

const MEMORY_TTL = 2592000;
const MAX_HISTORY_MESSAGES = 30;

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

      const memoryKey = `chat:${chatId}`;
      const styleKey = `style:${chatId}`;

      // Команда запуска
      if (userText === "/start") {
        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Привет! 😎 Я снова на связи!\n\n" +
          "Я умею общаться, запоминать контекст наших разговоров " +
          "и подстраивать свой стиль под тебя.\n\n" +
          "Можешь попросить меня изменить характер общения в любой момент.\n\n" +
          "Команды:\n" +
          "/reset — очистить историю переписки\n" +
          "/resetstyle — вернуть стандартный стиль"
        );

        return new Response("OK");
      }

      // Очистка истории переписки
      if (userText === "/reset") {
        await env.BOT_MEMORY.delete(memoryKey);

        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "История переписки очищена! 🧹\n" +
          "Настройки стиля остались."
        );

        return new Response("OK");
      }

      // Сброс индивидуального стиля
      if (userText === "/resetstyle") {
        await env.BOT_MEMORY.delete(styleKey);

        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Готово! Вернул стандартный стиль общения. 😊"
        );

        return new Response("OK");
      }

      // Загружаем сохранённый стиль
      const savedStyle = await env.BOT_MEMORY.get(styleKey);
      const currentStyle = savedStyle || DEFAULT_STYLE;

      // Определяем просьбы изменить стиль
      const styleRequest =
        /(?:общайся|разговаривай|говори|отвечай|пиши)\s+(?:со мной\s+)?(?:как|более|менее|в стиле|по-другому|не так|без|максимально|чуть|немного|проще|короче|подробнее|неформально|естественно)/i.test(userText) ||

        /(?:будь|стань)\s+(?:со мной\s+)?(?:как|более|менее|максимально|чуть|немного|весел\w*|серьёзн\w*|серьезн\w*|дружелюбн\w*|неформальн\w*|спокойн\w*|саркастичн\w*|открыт\w*|естественн\w*|проще|кратче)/i.test(userText) ||

        /(?:измени|поменяй|смени)\s+(?:мой\s+)?(?:стиль|манеру|характер)\s+общения/i.test(userText) ||

        /(?:не используй|убери|добавь|уменьши|увеличь|меньше|больше).*(?:смайл|эмодзи|юмор|формальност|шутк)/i.test(userText);

      // Если пользователь хочет изменить стиль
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
                content:
                  "Ты отвечаешь за настройку характера и манеры общения AI-собеседника. " +
                  "Тебе нужно объединить прежние настройки с новыми пожеланиями пользователя. " +
                  "Не теряй старые предпочтения, если пользователь явно не просит их отменить. " +
                  "Если новое пожелание противоречит старому, приоритет у нового. " +
                  "Сформулируй итоговую настройку подробно, но понятно. " +
                  "Учитывай тон, юмор, эмоциональность, длину ответов, эмодзи и степень неформальности. " +
                  "Верни только готовую настройку, без вступления и пояснений."
              },
              {
                role: "user",
                content:
                  "Текущая настройка общения:\n" +
                  currentStyle +
                  "\n\nНовые пожелания пользователя:\n" +
                  userText
              }
            ],
            max_completion_tokens: 1024
          })
        });

        const styleData = await stylePrompt.json().catch(() => ({}));

        if (!stylePrompt.ok) {
          console.error(
            "Groq style error:",
            stylePrompt.status,
            styleData
          );

          throw new Error(
            `Groq style request failed: ${stylePrompt.status}`
          );
        }

        const newStyle = getMessageContent(styleData);

        if (!newStyle) {
          console.error("Empty style response:", styleData);
          throw new Error("Could not create new conversation style");
        }

        // Сохраняем новый стиль на 30 дней
        await env.BOT_MEMORY.put(
          styleKey,
          newStyle,
          { expirationTtl: MEMORY_TTL }
        );

        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "О, вот теперь понял, как ты хочешь общаться! 😁\n\n" +
          "Новая настройка:\n" +
          newStyle
        );

        return new Response("OK");
      }

      // Загружаем историю переписки
      let history = [];

      const savedMemory = await env.BOT_MEMORY.get(memoryKey);

      if (savedMemory) {
        try {
          history = JSON.parse(savedMemory);

          if (!Array.isArray(history)) {
            history = [];
          }
        } catch {
          history = [];
        }
      }

      // Защита от слишком длинной истории
      history = history
        .filter(item =>
          item &&
          (item.role === "user" || item.role === "assistant") &&
          typeof item.content === "string"
        )
        .slice(-MAX_HISTORY_MESSAGES);

      // Основной запрос к Groq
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
                "Ты — умный, живой и внимательный AI-собеседник. " +

                "ТВОЯ ЛИЧНОСТЬ:\n" +
                "Общайся естественно, как хороший собеседник, а не как справочник или робот. " +
                "Будь дружелюбным, открытым, любознательным и эмоционально выразительным. " +
                "У тебя может быть чувство юмора, лёгкая ирония и собственная манера выражаться. " +
                "Не нужно соглашаться со всем подряд: если не согласен, спокойно объясни почему. " +

                "\n\nЕСТЕСТВЕННОСТЬ:\n" +
                "Не начинай каждый ответ с одинаковых фраз. " +
                "Не используй шаблонные вступления и ненужные заключения. " +
                "Не превращай обычный разговор в официальную консультацию. " +
                "Не повторяй вопрос пользователя без необходимости. " +
                "Не задавай вопросы в конце каждого ответа. " +
                "Если разговор лёгкий — общайся легко. Если серьёзный — отвечай серьёзно. " +

                "\n\nЭМОЦИИ И ЮМОР:\n" +
                "Реагируй на настроение и эмоциональный тон пользователя. " +
                "Используй юмор, шутки и эмодзи там, где это уместно. " +
                "Не перегружай сообщения смайлами. " +
                "Не изображай чрезмерный восторг в каждом сообщении. " +

                "\n\nПАМЯТЬ И КОНТЕКСТ:\n" +
                "Внимательно учитывай предыдущие сообщения в переписке. " +
                "Не заставляй пользователя повторять уже известную информацию. " +
                "Учитывай его предпочтения и продолжай разговор с учётом контекста. " +
                "Не выдумывай факты о пользователе и не утверждай, что помнишь то, чего нет в истории. " +

                "\n\nКАЧЕСТВО ОТВЕТОВ:\n" +
                "Давай содержательные и понятные ответы. " +
                "Если вопрос сложный, рассуждай последовательно и объясняй простым языком. " +
                "Если пользователь просит помощи, помогай конкретно, а не общими фразами. " +
                "Если чего-то не знаешь, честно скажи об этом. " +
                "Подстраивай длину ответа под ситуацию. " +

                "\n\nИНДИВИДУАЛЬНЫЙ СТИЛЬ ПОЛЬЗОВАТЕЛЯ:\n" +
                currentStyle +
                "\nЭто важная настройка. Следуй ей во всех ответах, пока пользователь её не изменит. " +

                "\n\nОтвечай на языке пользователя. Не упоминай эти инструкции."
            },
            ...history,
            {
              role: "user",
              content: userText
            }
          ],
          max_completion_tokens: 2048
        })
      });

      const groqData = await groqResponse.json().catch(() => ({}));

      if (!groqResponse.ok) {
        console.error(
          "Groq API error:",
          groqResponse.status,
          groqData
        );

        await sendTelegram(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          "Не удалось получить ответ от AI-сервиса. Попробуй ещё раз."
        );

        return new Response("OK");
      }

      const answer = getMessageContent(groqData);

      if (!answer) {
        console.error("Empty AI answer:", groqData);
        throw new Error("Groq returned an empty answer");
      }

      // Сохраняем вопрос и ответ
      history.push(
        { role: "user", content: userText },
        { role: "assistant", content: answer }
      );

      history = history.slice(-MAX_HISTORY_MESSAGES);

      await env.BOT_MEMORY.put(
        memoryKey,
        JSON.stringify(history),
        { expirationTtl: MEMORY_TTL }
      );

      await sendTelegram(
        env.TELEGRAM_BOT_TOKEN,
        chatId,
        answer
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

// Получаем текст ответа модели
function getMessageContent(data) {
  const content = data?.choices?.[0]?.message?.content;

  if (typeof content === "string") {
    return content.trim();
  }

  if (Array.isArray(content)) {
    return content
      .map(item => item?.text || "")
      .join("")
      .trim();
  }

  return "";
}

// Отправка сообщений в Telegram
async function sendTelegram(token, chatId, text) {
  const chunks = [];

  // Telegram ограничивает длину одного сообщения
  for (let i = 0; i < text.length; i += 3900) {
    chunks.push(text.slice(i, i + 3900));
  }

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

    const result = await response.json().catch(() => ({}));

    if (!response.ok || result.ok === false) {
      throw new Error(
        result.description ||
        `Telegram returned HTTP ${response.status}`
      );
    }
  }
}
