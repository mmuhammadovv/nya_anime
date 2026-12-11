-- Отчёт в Telegram — одна карточка, которая листается: помним, какое это сообщение
ALTER TABLE reports ADD COLUMN tg_message_id INTEGER;
