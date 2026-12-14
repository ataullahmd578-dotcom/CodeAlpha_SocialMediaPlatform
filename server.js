const path = require('node:path');
const express = require('express');
const db = require('./db');
const {
  hashPassword,
  verifyPassword,
  createSession,
  deleteSession,
  setSessionCookie,
  clearSessionCookie,
  attachUser,
  requireAuth,
} = require('./auth');
const { seedIfEmpty } = require('./seed');

seedIfEmpty();

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(attachUser);
app.use(express.static(path.join(__dirname, 'public')));

const VALID_ACCENT_COLORS = new Set([
  '#2563eb',
  '#db2777',
  '#059669',
  '#7c3aed',
  '#ea580c',
  '#0891b2',
  '#dc2626',
  '#4f46e5',
]);

function isSafeHttpUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    email: row.email,
    bio: row.bio,
    avatar_url: row.avatar_url,
    accent_color: row.accent_color,
    location: row.location,
    created_at: row.created_at,
  };
}

function getProfileSummary(username, viewerId) {
  const user = db
    .prepare(
      `SELECT
        u.id, u.username, u.display_name, u.bio, u.avatar_url, u.accent_color, u.location, u.created_at,
        (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS followers_count,
        (SELECT COUNT(*) FROM follows WHERE follower_id = u.id) AS following_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = u.id) AS posts_count,
        EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND following_id = u.id) AS is_following,
        EXISTS(SELECT 1 FROM follows WHERE follower_id = u.id AND following_id = ?) AS follows_me
      FROM users u
      WHERE u.username = ?`
    )
    .get(viewerId || -1, viewerId || -1, username);

  if (!user) return null;
  return {
    ...user,
    is_following: Boolean(user.is_following),
    follows_me: Boolean(user.follows_me),
  };
}

const POST_SELECT = `
  SELECT
    p.id, p.user_id, p.content, p.image_url, p.created_at, p.updated_at,
    u.username, u.display_name, u.avatar_url, u.accent_color,
    (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes_count,
    (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments_count,
    EXISTS(SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked_by_me,
    EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = u.id) AS author_followed_by_me
  FROM posts p
  JOIN users u ON u.id = p.user_id
`;

function formatPostRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    content: row.content,
    image_url: row.image_url,
    created_at: row.created_at,
    updated_at: row.updated_at,
    likes_count: Number(row.likes_count),
    comments_count: Number(row.comments_count),
    liked_by_me: Boolean(row.liked_by_me),
    author: {
      id: row.user_id,
      username: row.username,
      display_name: row.display_name,
      avatar_url: row.avatar_url,
      accent_color: row.accent_color,
      is_following: Boolean(row.author_followed_by_me),
    },
  };
}

function getPostById(postId, viewerId) {
  const row = db
    .prepare(`${POST_SELECT} WHERE p.id = ?`)
    .get(viewerId || -1, viewerId || -1, postId);
  return formatPostRow(row);
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// ================= AUTH =================
app.post('/api/auth/register', (req, res) => {
  const username = String(req.body.username || '').trim();
  const displayName = String(req.body.display_name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    return res.status(400).json({
      error: 'Username must be 3–24 characters using letters, numbers, or underscores.',
    });
  }
  if (displayName.length < 1 || displayName.length > 50) {
    return res.status(400).json({ error: 'Display name must be between 1 and 50 characters.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const existing = db
    .prepare('SELECT id, username, email FROM users WHERE username = ? OR email = ?')
    .get(username, email);

  if (existing) {
    if (existing.username.toLowerCase() === username.toLowerCase()) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }
    return res.status(409).json({ error: 'An account with that email already exists.' });
  }

  const colors = Array.from(VALID_ACCENT_COLORS);
  const accentColor = colors[Math.floor(Math.random() * colors.length)];
  const passwordHash = hashPassword(password);
  const now = new Date().toISOString();

  const result = db
    .prepare(
      `INSERT INTO users (username, display_name, email, password_hash, accent_color, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(username.toLowerCase(), displayName, email, passwordHash, accentColor, now);

  const userId = Number(result.lastInsertRowid);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  const { token } = createSession(userId);
  setSessionCookie(res, token);

  res.status(201).json({ user: sanitizeUser(user), token });
});

app.post('/api/auth/login', (req, res) => {
  const identifier = String(req.body.identifier || '').trim();
  const password = String(req.body.password || '');

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Username/email and password are required.' });
  }

  const user = db
    .prepare('SELECT * FROM users WHERE username = ? OR email = ?')
    .get(identifier, identifier.toLowerCase());

  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  const { token } = createSession(user.id);
  setSessionCookie(res, token);

  res.json({ user: sanitizeUser(user), token });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.sessionToken) {
    deleteSession(req.sessionToken);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.user) {
    return res.json({ user: null });
  }
  const profile = getProfileSummary(req.user.username, req.user.id);
  res.json({ user: { ...req.user, ...profile } });
});

// ================= USERS & PROFILES =================
app.get('/api/users/suggestions', (req, res) => {
  const viewerId = req.user ? req.user.id : -1;
  const rows = db
    .prepare(
      `SELECT
        u.id, u.username, u.display_name, u.bio, u.avatar_url, u.accent_color,
        (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS followers_count,
        EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND following_id = u.id) AS is_following
      FROM users u
      WHERE u.id != ?
      ORDER BY is_following ASC, followers_count DESC, u.id ASC
      LIMIT 6`
    )
    .all(viewerId, viewerId);

  res.json({
    users: rows.map((u) => ({
      ...u,
      followers_count: Number(u.followers_count),
      is_following: Boolean(u.is_following),
    })),
  });
});

app.get('/api/users/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  const viewerId = req.user ? req.user.id : -1;
  if (!q) {
    return res.json({ users: [] });
  }
  const likePattern = `%${q}%`;
  const rows = db
    .prepare(
      `SELECT
        u.id, u.username, u.display_name, u.bio, u.avatar_url, u.accent_color,
        (SELECT COUNT(*) FROM follows WHERE following_id = u.id) AS followers_count,
        EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND following_id = u.id) AS is_following
      FROM users u
      WHERE u.username LIKE ? OR u.display_name LIKE ? OR u.bio LIKE ?
      ORDER BY followers_count DESC
      LIMIT 20`
    )
    .all(viewerId, likePattern, likePattern, likePattern);

  res.json({
    users: rows.map((u) => ({
      ...u,
      followers_count: Number(u.followers_count),
      is_following: Boolean(u.is_following),
    })),
  });
});

app.put('/api/users/me', requireAuth, (req, res) => {
  const displayName = String(req.body.display_name ?? req.user.display_name).trim();
  const bio = String(req.body.bio ?? req.user.bio).trim();
  const location = String(req.body.location ?? req.user.location).trim();
  const avatarUrl = String(req.body.avatar_url ?? req.user.avatar_url).trim();
  const accentColor = String(req.body.accent_color ?? req.user.accent_color).trim();

  if (displayName.length < 1 || displayName.length > 50) {
    return res.status(400).json({ error: 'Display name must be between 1 and 50 characters.' });
  }
  if (bio.length > 200) {
    return res.status(400).json({ error: 'Bio cannot exceed 200 characters.' });
  }
  if (location.length > 60) {
    return res.status(400).json({ error: 'Location cannot exceed 60 characters.' });
  }
  if (!isSafeHttpUrl(avatarUrl)) {
    return res.status(400).json({ error: 'Avatar URL must start with http:// or https://.' });
  }
  const finalAccent = VALID_ACCENT_COLORS.has(accentColor) ? accentColor : req.user.accent_color;

  db.prepare(
    `UPDATE users
     SET display_name = ?, bio = ?, location = ?, avatar_url = ?, accent_color = ?
     WHERE id = ?`
  ).run(displayName, bio, location, avatarUrl, finalAccent, req.user.id);

  const updated = getProfileSummary(req.user.username, req.user.id);
  res.json({ user: updated });
});

app.get('/api/users/:username', (req, res) => {
  const profile = getProfileSummary(req.params.username, req.user ? req.user.id : -1);
  if (!profile) {
    return res.status(404).json({ error: 'User not found.' });
  }
  res.json({ user: profile });
});

app.post('/api/users/:username/follow', requireAuth, (req, res) => {
  const target = db
    .prepare('SELECT id, username FROM users WHERE username = ?')
    .get(req.params.username);

  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }
  if (target.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot follow yourself.' });
  }

  const existing = db
    .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user.id, target.id);

  let following;
  if (existing) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(
      req.user.id,
      target.id
    );
    following = false;
  } else {
    db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)').run(
      req.user.id,
      target.id
    );
    following = true;
  }

  const counts = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM follows WHERE following_id = ?) AS followers_count,
        (SELECT COUNT(*) FROM follows WHERE follower_id = ?) AS following_count`
    )
    .get(target.id, target.id);

  res.json({
    following,
    followers_count: Number(counts.followers_count),
    following_count: Number(counts.following_count),
  });
});

app.get('/api/users/:username/followers', (req, res) => {
  const target = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const viewerId = req.user ? req.user.id : -1;
  const rows = db
    .prepare(
      `SELECT
        u.id, u.username, u.display_name, u.bio, u.avatar_url, u.accent_color,
        EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND following_id = u.id) AS is_following
      FROM follows f
      JOIN users u ON u.id = f.follower_id
      WHERE f.following_id = ?
      ORDER BY f.created_at DESC`
    )
    .all(viewerId, target.id);

  res.json({
    users: rows.map((u) => ({ ...u, is_following: Boolean(u.is_following) })),
  });
});

app.get('/api/users/:username/following', (req, res) => {
  const target = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const viewerId = req.user ? req.user.id : -1;
  const rows = db
    .prepare(
      `SELECT
        u.id, u.username, u.display_name, u.bio, u.avatar_url, u.accent_color,
        EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND following_id = u.id) AS is_following
      FROM follows f
      JOIN users u ON u.id = f.following_id
      WHERE f.follower_id = ?
      ORDER BY f.created_at DESC`
    )
    .all(viewerId, target.id);

  res.json({
    users: rows.map((u) => ({ ...u, is_following: Boolean(u.is_following) })),
  });
});

app.get('/api/users/:username/posts', (req, res) => {
  const target = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const viewerId = req.user ? req.user.id : -1;
  const rows = db
    .prepare(`${POST_SELECT} WHERE p.user_id = ? ORDER BY p.created_at DESC, p.id DESC`)
    .all(viewerId, viewerId, target.id);

  res.json({ posts: rows.map(formatPostRow) });
});

app.get('/api/users/:username/likes', (req, res) => {
  const target = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(req.params.username);
  if (!target) return res.status(404).json({ error: 'User not found.' });

  const viewerId = req.user ? req.user.id : -1;
  const rows = db
    .prepare(
      `${POST_SELECT}
       JOIN likes ul ON ul.post_id = p.id
       WHERE ul.user_id = ?
       ORDER BY ul.created_at DESC, p.id DESC`
    )
    .all(viewerId, viewerId, target.id);

  res.json({ posts: rows.map(formatPostRow) });
});

// ================= POSTS, LIKES & COMMENTS =================
app.get('/api/posts', (req, res) => {
  const viewerId = req.user ? req.user.id : -1;
  const feed = req.query.feed === 'following' ? 'following' : 'explore';
  const q = String(req.query.q || '').trim();
  const tag = String(req.query.tag || '').trim().replace(/^#/, '');
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

  if (feed === 'following' && !req.user) {
    return res.json({ posts: [], requiresAuth: true });
  }

  const whereClauses = [];
  const params = [viewerId, viewerId];

  if (feed === 'following' && req.user) {
    whereClauses.push(
      `(p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?))`
    );
    params.push(req.user.id, req.user.id);
  }

  if (q) {
    const pattern = `%${q}%`;
    whereClauses.push(`(p.content LIKE ? OR u.username LIKE ? OR u.display_name LIKE ?)`);
    params.push(pattern, pattern, pattern);
  }

  if (tag) {
    whereClauses.push(`p.content LIKE ?`);
    params.push(`%#${tag}%`);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const sql = `${POST_SELECT} ${whereSql} ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  const rows = db.prepare(sql).all(...params);
  res.json({ posts: rows.map(formatPostRow) });
});

app.get('/api/posts/:id', (req, res) => {
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId <= 0) {
    return res.status(400).json({ error: 'Invalid post ID.' });
  }
  const post = getPostById(postId, req.user ? req.user.id : -1);
  if (!post) {
    return res.status(404).json({ error: 'Post not found.' });
  }
  const comments = db
    .prepare(
      `SELECT
        c.id, c.post_id, c.user_id, c.content, c.created_at,
        u.username, u.display_name, u.avatar_url, u.accent_color
      FROM comments c
      JOIN users u ON u.id = c.user_id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC, c.id ASC`
    )
    .all(postId);

  res.json({ post, comments });
});

app.post('/api/posts', requireAuth, (req, res) => {
  const content = String(req.body.content || '').trim();
  const imageUrl = String(req.body.image_url || '').trim();

  if (content.length < 1 || content.length > 500) {
    return res.status(400).json({ error: 'Post content must be between 1 and 500 characters.' });
  }
  if (!isSafeHttpUrl(imageUrl)) {
    return res.status(400).json({ error: 'Image URL must start with http:// or https://.' });
  }

  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO posts (user_id, content, image_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(req.user.id, content, imageUrl, now, now);

  const post = getPostById(Number(result.lastInsertRowid), req.user.id);
  res.status(201).json({ post });
});

app.put('/api/posts/:id', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
  if (!existing) {
    return res.status(404).json({ error: 'Post not found.' });
  }
  if (existing.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only edit your own posts.' });
  }

  const content = String(req.body.content || '').trim();
  const imageUrl = String(req.body.image_url ?? existing.image_url).trim();
  if (content.length < 1 || content.length > 500) {
    return res.status(400).json({ error: 'Post content must be between 1 and 500 characters.' });
  }
  if (!isSafeHttpUrl(imageUrl)) {
    return res.status(400).json({ error: 'Image URL must start with http:// or https://.' });
  }

  db.prepare('UPDATE posts SET content = ?, image_url = ?, updated_at = ? WHERE id = ?').run(
    content,
    imageUrl,
    new Date().toISOString(),
    postId
  );

  res.json({ post: getPostById(postId, req.user.id) });
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const existing = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(postId);
  if (!existing) {
    return res.status(404).json({ error: 'Post not found.' });
  }
  if (existing.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own posts.' });
  }

  db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
  res.json({ ok: true });
});

app.post('/api/posts/:id/like', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  const existing = db
    .prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?')
    .get(req.user.id, postId);

  let liked;
  if (existing) {
    db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.user.id, postId);
    liked = false;
  } else {
    db.prepare('INSERT INTO likes (user_id, post_id) VALUES (?, ?)').run(req.user.id, postId);
    liked = true;
  }

  const { count } = db
    .prepare('SELECT COUNT(*) AS count FROM likes WHERE post_id = ?')
    .get(postId);

  res.json({ liked, likes_count: Number(count) });
});

app.get('/api/posts/:id/comments', (req, res) => {
  const postId = Number(req.params.id);
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  const comments = db
    .prepare(
      `SELECT
        c.id, c.post_id, c.user_id, c.content, c.created_at,
        u.username, u.display_name, u.avatar_url, u.accent_color
      FROM comments c
      JOIN users u ON u.id = c.user_id
      WHERE c.post_id = ?
      ORDER BY c.created_at ASC, c.id ASC`
    )
    .all(postId);

  res.json({ comments });
});

app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  const content = String(req.body.content || '').trim();
  if (content.length < 1 || content.length > 300) {
    return res.status(400).json({ error: 'Comment must be between 1 and 300 characters.' });
  }

  const now = new Date().toISOString();
  const result = db
    .prepare('INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, ?)')
    .run(postId, req.user.id, content, now);

  const comment = db
    .prepare(
      `SELECT
        c.id, c.post_id, c.user_id, c.content, c.created_at,
        u.username, u.display_name, u.avatar_url, u.accent_color
      FROM comments c
      JOIN users u ON u.id = c.user_id
      WHERE c.id = ?`
    )
    .get(Number(result.lastInsertRowid));

  const { count } = db
    .prepare('SELECT COUNT(*) AS count FROM comments WHERE post_id = ?')
    .get(postId);

  res.status(201).json({ comment, comments_count: Number(count) });
});

app.delete('/api/comments/:id', requireAuth, (req, res) => {
  const commentId = Number(req.params.id);
  const existing = db
    .prepare(
      `SELECT c.id, c.user_id, c.post_id, p.user_id AS post_author_id
       FROM comments c
       JOIN posts p ON p.id = c.post_id
       WHERE c.id = ?`
    )
    .get(commentId);

  if (!existing) {
    return res.status(404).json({ error: 'Comment not found.' });
  }
  if (existing.user_id !== req.user.id && existing.post_author_id !== req.user.id) {
    return res.status(403).json({ error: 'You cannot delete this comment.' });
  }

  db.prepare('DELETE FROM comments WHERE id = ?').run(commentId);
  const { count } = db
    .prepare('SELECT COUNT(*) AS count FROM comments WHERE post_id = ?')
    .get(existing.post_id);

  res.json({ ok: true, post_id: existing.post_id, comments_count: Number(count) });
});

// ================= TRENDING TAGS =================
app.get('/api/trending', (_req, res) => {
  const rows = db.prepare('SELECT content FROM posts ORDER BY created_at DESC LIMIT 200').all();
  const counts = new Map();
  for (const row of rows) {
    const matches = row.content.match(/#[a-zA-Z0-9_]{2,30}/g);
    if (!matches) continue;
    for (const raw of matches) {
      const tag = raw.toLowerCase();
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  const tags = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([tag, count]) => ({ tag, count }));

  res.json({ tags });
});

// SPA fallback for frontend routes (must come after /api routes)
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found.' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, () => {
    console.log(`Pulse Social Platform running at http://localhost:${PORT}`);
  });
}

module.exports = app;
