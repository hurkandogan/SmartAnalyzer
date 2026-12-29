import { config } from '../config/index.js';
import { getUserTelegramConfig } from './firebase.js';
import { logger } from '../utils/logger.js';

async function postTelegramMessage(botToken, chatId, text, parseMode = 'HTML') {
  if (!botToken || !chatId) {
    logger.warn('[Telegram] Missing botToken or chatId, skipping message.');
    return false;
  }

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: parseMode,
        disable_web_page_preview: true,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      logger.warn(`[Telegram] Failed (${res.status}): ${errText}. Retrying plain text...`);
      const retry = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: text.replace(/<[^>]+>/g, ''),
          disable_web_page_preview: true,
        }),
      });
      return retry.ok;
    }
    return true;
  } catch (err) {
    logger.error(`[Telegram] Error sending message: ${err.message}`);
    return false;
  }
}

/**
 * Send a general market / signal alert to the shared public channel.
 */
export async function sendPublicTelegram(text) {
  const token = process.env.TELEGRAM_PUBLIC_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_PUBLIC_CHANNEL_ID;
  return postTelegramMessage(token, chatId, text);
}

/**
 * Send a private message strictly to the primary owner's .env private Telegram DM.
 * Zero Firestore reads/writes — used by local-only tools like the Autonomous Paper Bot.
 */
export async function sendOwnerPrivateTelegram(text) {
  const token = process.env.TELEGRAM_PRIVATE_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_PRIVATE_CHAT_ID;
  return postTelegramMessage(token, chatId, text);
}

/**
 * Send a private portfolio / position alert strictly to a specific user's Telegram.
 * Checks Firestore users/{userId}/configuration/telegram first, then falls back
 * to .env TELEGRAM_PRIVATE_* for the primary owner (FIREBASE_USER_ID).
 * Never leaks private alerts to the public channel.
 */
export async function sendPrivateTelegram(userId, text) {
  let botToken = null;
  let chatId = null;

  try {
    if (userId) {
      const userCfg = await getUserTelegramConfig(userId);
      if (userCfg) {
        if (userCfg.enabled === false) {
          logger.info(`[Telegram] Private Telegram disabled for user ${userId}; skipping alert.`);
          return false;
        }
        botToken = userCfg.bot_token || userCfg.botToken || process.env.TELEGRAM_PRIVATE_BOT_TOKEN || null;
        chatId = userCfg.chat_id || userCfg.chatId || null;
      }
    }
  } catch (err) {
    logger.warn(`[Telegram] Could not load Firestore telegram config for ${userId}: ${err.message}`);
  }

  // Fallback to owner's .env private channel if this is the primary user
  if ((!botToken || !chatId) && userId && userId === config.FIREBASE_USER_ID) {
    botToken = process.env.TELEGRAM_PRIVATE_BOT_TOKEN;
    chatId = process.env.TELEGRAM_PRIVATE_CHAT_ID;
  }

  if (!botToken || !chatId) {
    logger.info(`[Telegram] No private Telegram configured for user ${userId}; skipping private alert.`);
    return false;
  }

  return postTelegramMessage(botToken, chatId, text);
}
