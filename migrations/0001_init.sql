-- Аккаунты
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at INTEGER NOT NULL,
  tg_chat_id INTEGER UNIQUE,
  tg_username TEXT,
  tg_link_code TEXT,
  tg_link_expires INTEGER,
  notify_episodes INTEGER NOT NULL DEFAULT 1,
  notify_reports INTEGER NOT NULL DEFAULT 1,
  ai_day TEXT,
  ai_used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- Трекер. Карточка тайтла копируется сюда, чтобы списки открывались без запросов к Yummy.
CREATE TABLE entries (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  anime_id INTEGER NOT NULL,
  status TEXT NOT NULL,            -- watching | planned | completed | paused | dropped
  episode INTEGER NOT NULL DEFAULT 0,
  score INTEGER,                   -- 1..10
  drop_reason TEXT,
  notify INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  poster TEXT,
  episodes_total INTEGER,
  episodes_aired INTEGER,
  duration_min INTEGER,
  genres TEXT,                     -- JSON array
  kind TEXT,                       -- tv, movie, ova...
  year INTEGER,
  started_at INTEGER,
  completed_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, anime_id)
);
CREATE INDEX entries_status ON entries(user_id, status, updated_at);
CREATE INDEX entries_anime ON entries(anime_id);

-- История +1 серии, для статистики по месяцам
CREATE TABLE watch_log (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  anime_id INTEGER NOT NULL,
  episode INTEGER NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 24,
  at INTEGER NOT NULL
);
CREATE INDEX watch_log_user ON watch_log(user_id, at);

-- Скрытое: из календаря, из топов («не то»), из отчётов («пропустить»)
CREATE TABLE dismissed (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  anime_id INTEGER NOT NULL,
  kind TEXT NOT NULL,              -- calendar | top | report
  title TEXT,
  poster TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, anime_id, kind)
);

-- Персональные топы
CREATE TABLE tops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  rules TEXT NOT NULL DEFAULT '[]',  -- JSON: понятые из запроса условия
  items TEXT NOT NULL DEFAULT '[]',  -- JSON: [{id,url,title,poster,why,mal,episodes,hooks}]
  source TEXT NOT NULL DEFAULT 'ai', -- ai | archive | manual
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX tops_user ON tops(user_id, updated_at);

-- Гайды собираются один раз и хранятся для всех
CREATE TABLE guides (
  anime_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Еженедельные отчёты
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week TEXT NOT NULL,              -- 2026-W50
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  UNIQUE (user_id, week)
);

-- Решения по анонсам из отчёта
CREATE TABLE decisions (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  anime_id INTEGER NOT NULL,
  decision TEXT NOT NULL,          -- track | skip
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, anime_id)
);

-- Сколько серий вышло на момент последней проверки (для уведомлений)
CREATE TABLE aired_seen (
  anime_id INTEGER PRIMARY KEY,
  aired INTEGER NOT NULL,
  checked_at INTEGER NOT NULL
);
