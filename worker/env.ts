export interface Env {
  DB: D1Database;
  AI: Ai;
  ASSETS: Fetcher;
  SITE_URL: string;
  AI_DAILY_LIMIT: string;
  /** Только для локальной разработки */
  YANI_BASE?: string;
  /** Только для локальной проверки бота: поддельный сервер Telegram */
  TG_BASE?: string;
  /** Секреты: задаются через `wrangler secret put` */
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  ANTHROPIC_API_KEY?: string;
  /** Бесплатный ключ Google AI Studio: ИИ для топов и гайдов вместо Workers AI */
  GEMINI_API_KEY?: string;
  /** Необязательно: другая модель Gemini */
  GEMINI_MODEL?: string;
}
