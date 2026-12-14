const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-social-test-'));
process.env.DB_PATH = path.join(tempDir, 'test.db');

const db = require('../db');
const app = require('../server');

let server;
let baseUrl;

async function request(endpoint, { method = 'GET', body, cookie } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, setCookie };
}

async function runTests() {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Seeded data check
    const feedRes = await request('/api/posts?feed=explore');
    assert.equal(feedRes.status, 200);
    assert.ok(feedRes.data.posts.length >= 6, 'Expected seeded posts');

    // 2. Register a new user
    const regRes = await request('/api/auth/register', {
      method: 'POST',
      body: {
        username: 'jordan_test',
        display_name: 'Jordan Test',
        email: 'jordan@test.local',
        password: 'secret123',
      },
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.data.user.username, 'jordan_test');
    const jordanCookie = regRes.setCookie.split(';')[0];

    // 3. Edit profile
    const editProfRes = await request('/api/users/me', {
      method: 'PUT',
      cookie: jordanCookie,
      body: {
        display_name: 'Jordan Updated',
        bio: 'Testing Pulse social app #qa',
        location: 'Remote',
        accent_color: '#7c3aed',
      },
    });
    assert.equal(editProfRes.status, 200);
    assert.equal(editProfRes.data.user.display_name, 'Jordan Updated');
    assert.equal(editProfRes.data.user.location, 'Remote');

    // 4. Create, edit, like, comment, and delete post
    const createPostRes = await request('/api/posts', {
      method: 'POST',
      cookie: jordanCookie,
      body: { content: 'Hello Pulse world! #testing' },
    });
    assert.equal(createPostRes.status, 201);
    const postId = createPostRes.data.post.id;

    const likeRes = await request(`/api/posts/${postId}/like`, {
      method: 'POST',
      cookie: jordanCookie,
    });
    assert.equal(likeRes.status, 200);
    assert.equal(likeRes.data.liked, true);
    assert.equal(likeRes.data.likes_count, 1);

    const unlikeRes = await request(`/api/posts/${postId}/like`, {
      method: 'POST',
      cookie: jordanCookie,
    });
    assert.equal(unlikeRes.data.liked, false);
    assert.equal(unlikeRes.data.likes_count, 0);

    const commentRes = await request(`/api/posts/${postId}/comments`, {
      method: 'POST',
      cookie: jordanCookie,
      body: { content: 'First comment on my own post!' },
    });
    assert.equal(commentRes.status, 201);
    assert.equal(commentRes.data.comments_count, 1);
    const commentId = commentRes.data.comment.id;

    const delCommentRes = await request(`/api/comments/${commentId}`, {
      method: 'DELETE',
      cookie: jordanCookie,
    });
    assert.equal(delCommentRes.status, 200);
    assert.equal(delCommentRes.data.comments_count, 0);

    // 5. Follow / unfollow system & following feed
    const followRes = await request('/api/users/alex/follow', {
      method: 'POST',
      cookie: jordanCookie,
    });
    assert.equal(followRes.status, 200);
    assert.equal(followRes.data.following, true);

    const followingFeed = await request('/api/posts?feed=following', {
      cookie: jordanCookie,
    });
    assert.equal(followingFeed.status, 200);
    assert.ok(
      followingFeed.data.posts.some((p) => p.author.username === 'alex'),
      'Following feed should include posts from @alex'
    );

    // Self-follow must be rejected
    const selfFollow = await request('/api/users/jordan_test/follow', {
      method: 'POST',
      cookie: jordanCookie,
    });
    assert.equal(selfFollow.status, 400);

    // Unfollow
    const unfollowRes = await request('/api/users/alex/follow', {
      method: 'POST',
      cookie: jordanCookie,
    });
    assert.equal(unfollowRes.data.following, false);

    // Delete post
    const delPostRes = await request(`/api/posts/${postId}`, {
      method: 'DELETE',
      cookie: jordanCookie,
    });
    assert.equal(delPostRes.status, 200);

    console.log('ALL API TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
