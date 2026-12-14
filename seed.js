const db = require('./db');
const { hashPassword } = require('./auth');

function seedIfEmpty() {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (count > 0) return;

  const demoPasswordHash = hashPassword('password123');

  const insertUser = db.prepare(`
    INSERT INTO users (username, display_name, email, password_hash, bio, avatar_url, accent_color, location, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const users = [
    [
      'alex',
      'Alex Rivera',
      'alex@pulse.social',
      demoPasswordHash,
      'Frontend engineer & coffee tinkerer. Building tiny web apps and sharing UI craft.',
      '',
      '#2563eb',
      'San Francisco, CA',
      '2026-01-12T10:00:00Z',
    ],
    [
      'maya',
      'Maya Lin',
      'maya@pulse.social',
      demoPasswordHash,
      'Product designer obsessed with typography, micro-interactions, and sunlit workspaces.',
      '',
      '#db2777',
      'Brooklyn, NY',
      '2026-01-20T14:30:00Z',
    ],
    [
      'devon',
      'Devon Brooks',
      'devon@pulse.social',
      demoPasswordHash,
      'Backend architect. SQLite enthusiast. Running trails on weekends.',
      '',
      '#059669',
      'Seattle, WA',
      '2026-02-05T09:15:00Z',
    ],
    [
      'sara',
      'Sara Patel',
      'sara@pulse.social',
      demoPasswordHash,
      'Creative technologist & indie maker. Exploring generative art and sound.',
      '',
      '#7c3aed',
      'Austin, TX',
      '2026-02-18T16:45:00Z',
    ],
  ];

  const userIds = {};
  for (const u of users) {
    const res = insertUser.run(...u);
    userIds[u[0]] = Number(res.lastInsertRowid);
  }

  const insertPost = db.prepare(`
    INSERT INTO posts (user_id, content, image_url, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const now = Date.now();
  const minsAgo = (m) => new Date(now - m * 60 * 1000).toISOString();

  const posts = [
    [
      userIds.maya,
      'Just finished refining our new design system tokens. Subtle shadows + crisp 1px borders make cards feel effortlessly tactile. #design #ui',
      '',
      minsAgo(380),
    ],
    [
      userIds.devon,
      'Hot take: SQLite in WAL mode handles way more concurrent traffic than most teams give it credit for. Simple, fast, zero ops overhead. #backend #sqlite',
      '',
      minsAgo(290),
    ],
    [
      userIds.sara,
      'Morning walk before diving into shaders and canvas experiments. Sometimes stepping away from the screen solves the bug in five minutes. #creativecoding',
      '',
      minsAgo(180),
    ],
    [
      userIds.alex,
      'Shipped the first version of Pulse today! Built with Express.js, vanilla HTML/CSS/JS, and relational SQLite tables for users, posts, comments, likes, and follows. #webdev #buildinpublic',
      '',
      minsAgo(95),
    ],
    [
      userIds.maya,
      'Tip for clean feeds: let whitespace breathe around user avatars and keep secondary actions muted until hover. #ux #typography',
      '',
      minsAgo(42),
    ],
    [
      userIds.alex,
      'Anyone else experimenting with zero-dependency browser UIs lately? Modern CSS grid + fetch feels refreshingly fast. #javascript #css',
      '',
      minsAgo(15),
    ],
  ];

  const postIds = [];
  for (const [uid, content, img, ts] of posts) {
    const res = insertPost.run(uid, content, img, ts, ts);
    postIds.push(Number(res.lastInsertRowid));
  }

  const insertComment = db.prepare(`
    INSERT INTO comments (post_id, user_id, content, created_at)
    VALUES (?, ?, ?, ?)
  `);

  insertComment.run(postIds[0], userIds.alex, 'Couldn’t agree more — 1px hairline borders age so well.', minsAgo(340));
  insertComment.run(postIds[0], userIds.sara, 'Love the contrast balance too!', minsAgo(310));
  insertComment.run(postIds[1], userIds.alex, 'WAL mode + proper indexes is magic.', minsAgo(250));
  insertComment.run(postIds[3], userIds.devon, 'Clean stack! Congrats on shipping.', minsAgo(75));
  insertComment.run(postIds[3], userIds.maya, 'The feed feels super snappy already.', minsAgo(60));
  insertComment.run(postIds[5], userIds.sara, 'Zero build step = instant joy for small projects.', minsAgo(10));

  const insertLike = db.prepare('INSERT OR IGNORE INTO likes (user_id, post_id) VALUES (?, ?)');
  insertLike.run(userIds.alex, postIds[0]);
  insertLike.run(userIds.devon, postIds[0]);
  insertLike.run(userIds.sara, postIds[0]);
  insertLike.run(userIds.alex, postIds[1]);
  insertLike.run(userIds.maya, postIds[1]);
  insertLike.run(userIds.maya, postIds[2]);
  insertLike.run(userIds.maya, postIds[3]);
  insertLike.run(userIds.devon, postIds[3]);
  insertLike.run(userIds.sara, postIds[3]);
  insertLike.run(userIds.alex, postIds[4]);
  insertLike.run(userIds.devon, postIds[5]);
  insertLike.run(userIds.maya, postIds[5]);

  const insertFollow = db.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)');
  insertFollow.run(userIds.alex, userIds.maya);
  insertFollow.run(userIds.alex, userIds.devon);
  insertFollow.run(userIds.maya, userIds.alex);
  insertFollow.run(userIds.maya, userIds.sara);
  insertFollow.run(userIds.devon, userIds.alex);
  insertFollow.run(userIds.sara, userIds.maya);
  insertFollow.run(userIds.sara, userIds.alex);
}

module.exports = { seedIfEmpty };
