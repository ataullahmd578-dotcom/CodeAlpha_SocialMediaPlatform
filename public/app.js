const state = {
  currentUser: null,
  view: 'feed', // 'feed' | 'profile'
  feedTab: 'explore', // 'explore' | 'following'
  profileUsername: null,
  profileTab: 'posts', // 'posts' | 'likes'
  searchQuery: '',
  activeTag: '',
  posts: [],
  openComments: new Set(),
  commentsByPost: new Map(),
  selectedAccent: '#2563eb',
};

// ================= API CLIENT =================
async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// ================= HELPERS =================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRichText(text) {
  let html = escapeHtml(text);
  html = html.replace(
    /#([a-zA-Z0-9_]{2,30})/g,
    '<span class="hashtag-link" data-tag="$1">#$1</span>'
  );
  html = html.replace(
    /@([a-zA-Z0-9_]{3,24})/g,
    '<span class="mention-link" data-username="$1">@$1</span>'
  );
  return html;
}

function formatRelativeTime(iso) {
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getInitials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function renderAvatar(user, sizeClass = '') {
  const bg = escapeHtml(user.accent_color || '#2563eb');
  if (user.avatar_url) {
    return `<div class="avatar ${sizeClass}" style="background:${bg}"><img src="${escapeHtml(user.avatar_url)}" alt="${escapeHtml(user.display_name)}" onerror="this.remove()" /></div>`;
  }
  return `<div class="avatar ${sizeClass}" style="background:${bg}">${escapeHtml(getInitials(user.display_name))}</div>`;
}

let toastTimer;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

// ================= THEME =================
function initTheme() {
  const saved = localStorage.getItem('pulse_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
  updateThemeLabels(saved);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('pulse_theme', next);
  updateThemeLabels(next);
}

function updateThemeLabels(theme) {
  const label = document.getElementById('themeLabel');
  if (label) label.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
}

// ================= AUTH & SESSION UI =================
async function loadSession() {
  const data = await api('/api/auth/me');
  state.currentUser = data.user;
  renderAuthShell();
}

function renderAuthShell() {
  const railSlot = document.getElementById('railUserSlot');
  const mobileAuthBtn = document.getElementById('mobileAuthBtn');
  const composerSignedIn = document.getElementById('composerSignedIn');
  const composerGuest = document.getElementById('composerGuest');
  const composerAvatar = document.getElementById('composerAvatar');

  if (state.currentUser) {
    railSlot.innerHTML = `
      <div class="user-pill">
        <div class="person-main" data-open-profile="${escapeHtml(state.currentUser.username)}">
          ${renderAvatar(state.currentUser, 'avatar-sm')}
          <div class="user-pill-info">
            <div class="user-pill-name">${escapeHtml(state.currentUser.display_name)}</div>
            <div class="user-pill-handle">@${escapeHtml(state.currentUser.username)}</div>
          </div>
        </div>
        <button class="icon-btn" id="logoutBtn" type="button" title="Sign out" aria-label="Sign out">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
        </button>
      </div>
    `;
    document.getElementById('logoutBtn').addEventListener('click', handleLogout);
    mobileAuthBtn.textContent = 'Sign Out';
    mobileAuthBtn.onclick = handleLogout;

    composerSignedIn.classList.remove('hidden');
    composerGuest.classList.add('hidden');
    composerAvatar.innerHTML = renderAvatar(state.currentUser);
  } else {
    railSlot.innerHTML = `
      <button class="btn btn-outline btn-full" id="railSignInBtn" type="button">Sign In / Register</button>
    `;
    document.getElementById('railSignInBtn').addEventListener('click', () => openAuthModal('login'));
    mobileAuthBtn.textContent = 'Sign In';
    mobileAuthBtn.onclick = () => openAuthModal('login');

    composerSignedIn.classList.add('hidden');
    composerGuest.classList.remove('hidden');
  }
}

function openAuthModal(tab = 'login') {
  switchAuthTab(tab);
  document.getElementById('loginError').classList.add('hidden');
  document.getElementById('registerError').classList.add('hidden');
  openModal('authModal');
}

function switchAuthTab(tab) {
  document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.authTab === tab);
  });
  document.getElementById('loginForm').classList.toggle('hidden', tab !== 'login');
  document.getElementById('registerForm').classList.toggle('hidden', tab !== 'register');
}

async function handleLogout() {
  await api('/api/auth/logout', { method: 'POST' });
  state.currentUser = null;
  renderAuthShell();
  showToast('Signed out');
  await refreshActiveView();
  await loadSidebarData();
}

// ================= NAVIGATION =================
function updateNavHighlight() {
  const activeKey =
    state.view === 'profile' ? 'profile' : state.feedTab === 'following' ? 'following' : 'explore';
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === activeKey);
  });
}

async function navigateToFeed(tab = 'explore') {
  state.view = 'feed';
  state.feedTab = tab;
  document.getElementById('feedView').classList.remove('hidden');
  document.getElementById('profileView').classList.add('hidden');

  document.querySelectorAll('[data-feed-tab]').forEach((btn) => {
    const isActive = btn.dataset.feedTab === tab;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });

  updateNavHighlight();
  await loadFeed();
}

async function navigateToProfile(username) {
  if (!username) {
    if (!state.currentUser) {
      openAuthModal('login');
      return;
    }
    username = state.currentUser.username;
  }
  state.view = 'profile';
  state.profileUsername = username;
  state.profileTab = 'posts';

  document.getElementById('feedView').classList.add('hidden');
  document.getElementById('profileView').classList.remove('hidden');
  document.querySelectorAll('[data-profile-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.profileTab === 'posts');
  });

  updateNavHighlight();
  await loadProfileView();
}

async function refreshActiveView() {
  if (state.view === 'profile' && state.profileUsername) {
    await loadProfileView();
  } else {
    await loadFeed();
  }
}

// ================= FEED & POSTS =================
function renderFilterBanner() {
  const bar = document.getElementById('activeFilterBar');
  const txt = document.getElementById('activeFilterText');
  if (state.activeTag) {
    txt.textContent = `Filtering posts by #${state.activeTag}`;
    bar.classList.remove('hidden');
  } else if (state.searchQuery) {
    txt.textContent = `Search results for "${state.searchQuery}"`;
    bar.classList.remove('hidden');
  } else {
    bar.classList.add('hidden');
  }
}

async function loadFeed() {
  renderFilterBanner();
  const params = new URLSearchParams({ feed: state.feedTab });
  if (state.searchQuery) params.set('q', state.searchQuery);
  if (state.activeTag) params.set('tag', state.activeTag);

  const listEl = document.getElementById('postsList');
  try {
    const data = await api(`/api/posts?${params.toString()}`);
    state.posts = data.posts;
    if (data.requiresAuth) {
      listEl.innerHTML = `
        <div class="empty-state">
          <h3>Sign in to see your Following feed</h3>
          <p>Follow creators you like and their updates will appear right here.</p>
          <button class="btn btn-primary btn-sm" id="feedPromptSignIn" type="button">Sign In</button>
        </div>
      `;
      document.getElementById('feedPromptSignIn').addEventListener('click', () => openAuthModal('login'));
      return;
    }
    renderPosts(listEl, state.posts);
  } catch (err) {
    listEl.innerHTML = `<div class="empty-state"><p>${escapeHtml(err.message)}</p></div>`;
  }
}

function renderPosts(container, posts) {
  if (!posts.length) {
    container.innerHTML = `
      <div class="empty-state">
        <h3>No posts yet</h3>
        <p>${state.feedTab === 'following' && state.view === 'feed'
          ? 'Follow people from "Who to follow" or switch to the For You tab.'
          : 'Try a different filter or share the first post!'}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = posts.map(buildPostCardHtml).join('');
}

function buildPostCardHtml(post) {
  const isOwn = state.currentUser && state.currentUser.id === post.user_id;
  const canFollow = state.currentUser && !isOwn;
  const commentsOpen = state.openComments.has(post.id);
  const comments = state.commentsByPost.get(post.id) || [];

  return `
    <article class="post-card" data-post-id="${post.id}">
      <div class="person-main" data-open-profile="${escapeHtml(post.author.username)}">
        ${renderAvatar(post.author)}
      </div>
      <div class="post-body-wrap">
        <div class="post-header">
          <div class="post-author-meta">
            <button class="author-name-btn" data-open-profile="${escapeHtml(post.author.username)}" type="button">
              ${escapeHtml(post.author.display_name)}
            </button>
            <span class="post-handle">@${escapeHtml(post.author.username)}</span>
            <span class="post-time">· ${formatRelativeTime(post.created_at)}</span>
          </div>
          <div class="post-header-actions">
            ${canFollow ? `
              <button class="btn btn-outline btn-xs ${post.author.is_following ? 'following' : ''}"
                      data-follow-user="${escapeHtml(post.author.username)}" type="button">
                ${post.author.is_following ? 'Following' : 'Follow'}
              </button>
            ` : ''}
            ${isOwn ? `
              <button class="btn btn-ghost btn-xs" data-edit-post="${post.id}" type="button">Edit</button>
              <button class="btn btn-danger-ghost btn-xs" data-delete-post="${post.id}" type="button">Delete</button>
            ` : ''}
          </div>
        </div>

        <div class="post-text">${formatRichText(post.content)}</div>

        ${post.image_url ? `
          <div class="post-image-wrap">
            <img src="${escapeHtml(post.image_url)}" alt="Post attachment" loading="lazy" onerror="this.parentElement.remove()" />
          </div>
        ` : ''}

        <div class="post-actions">
          <button class="action-btn like-btn ${post.liked_by_me ? 'liked' : ''}" data-like-post="${post.id}" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
            <span class="like-count">${post.likes_count}</span>
          </button>

          <button class="action-btn" data-toggle-comments="${post.id}" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
            </svg>
            <span class="comment-count">${post.comments_count}</span>
          </button>
        </div>

        <div class="comments-drawer ${commentsOpen ? '' : 'hidden'}" data-comments-drawer="${post.id}">
          <div class="comments-items">
            ${comments.map((c) => buildCommentHtml(c, post.user_id)).join('')}
          </div>
          <form class="comment-form" data-comment-form="${post.id}">
            <input type="text" placeholder="${state.currentUser ? 'Write a comment...' : 'Sign in to comment...'}" maxlength="300" required />
            <button class="btn btn-primary btn-xs" type="submit">Reply</button>
          </form>
        </div>
      </div>
    </article>
  `;
}

function buildCommentHtml(comment, postAuthorId) {
  const canDelete =
    state.currentUser &&
    (state.currentUser.id === comment.user_id || state.currentUser.id === postAuthorId);

  return `
    <div class="comment-item" data-comment-id="${comment.id}">
      <div class="person-main" data-open-profile="${escapeHtml(comment.username)}">
        ${renderAvatar(comment, 'avatar-sm')}
      </div>
      <div class="comment-main">
        <div class="comment-top">
          <div class="comment-meta">
            <button class="author-name-btn" data-open-profile="${escapeHtml(comment.username)}" type="button">
              ${escapeHtml(comment.display_name)}
            </button>
            <span class="post-handle">@${escapeHtml(comment.username)} · ${formatRelativeTime(comment.created_at)}</span>
          </div>
          ${canDelete ? `
            <button class="btn btn-danger-ghost btn-xs" data-delete-comment="${comment.id}" type="button">&times;</button>
          ` : ''}
        </div>
        <p class="comment-text">${formatRichText(comment.content)}</p>
      </div>
    </div>
  `;
}

// ================= PROFILE VIEW =================
async function loadProfileView() {
  const cardEl = document.getElementById('profileCard');
  const postsEl = document.getElementById('profilePostsList');

  try {
    const [{ user }, postsData] = await Promise.all([
      api(`/api/users/${encodeURIComponent(state.profileUsername)}`),
      api(`/api/users/${encodeURIComponent(state.profileUsername)}/${state.profileTab}`),
    ]);

    document.getElementById('profileHeaderName').textContent = user.display_name;
    document.getElementById('profileHeaderCount').textContent = `${user.posts_count} post${user.posts_count === 1 ? '' : 's'}`;

    const isSelf = state.currentUser && state.currentUser.id === user.id;
    const joined = new Date(user.created_at).toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    });

    cardEl.innerHTML = `
      <div class="profile-banner" style="background: linear-gradient(135deg, ${escapeHtml(user.accent_color)}, #0f172a)"></div>
      <div class="profile-details">
        <div class="profile-avatar-row">
          ${renderAvatar(user, 'avatar-lg')}
          <div>
            ${isSelf
              ? `<button class="btn btn-outline btn-sm" id="openEditProfileBtn" type="button">Edit Profile</button>`
              : `<button class="btn ${user.is_following ? 'btn-outline following' : 'btn-primary'} btn-sm" data-follow-user="${escapeHtml(user.username)}" type="button">${user.is_following ? 'Following' : 'Follow'}</button>`
            }
          </div>
        </div>
        <h1 class="profile-name">
          ${escapeHtml(user.display_name)}
          ${user.follows_me && !isSelf ? '<span class="badge-muted">Follows you</span>' : ''}
        </h1>
        <div class="profile-handle">@${escapeHtml(user.username)}</div>
        ${user.bio ? `<p class="profile-bio">${formatRichText(user.bio)}</p>` : ''}
        <div class="profile-meta-row">
          ${user.location ? `<span>Location: ${escapeHtml(user.location)}</span>` : ''}
          <span>Joined ${joined}</span>
        </div>
        <div class="profile-stats">
          <button class="stat-link" data-open-connections="following" data-username="${escapeHtml(user.username)}" type="button">
            <strong>${user.following_count}</strong> Following
          </button>
          <button class="stat-link" data-open-connections="followers" data-username="${escapeHtml(user.username)}" type="button">
            <strong>${user.followers_count}</strong> Follower${user.followers_count === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    `;

    if (isSelf) {
      document.getElementById('openEditProfileBtn').addEventListener('click', () => {
        openEditProfileModal(user);
      });
    }

    state.posts = postsData.posts;
    renderPosts(postsEl, state.posts);
  } catch (err) {
    cardEl.innerHTML = `<div class="empty-state"><h3>Profile unavailable</h3><p>${escapeHtml(err.message)}</p></div>`;
    postsEl.innerHTML = '';
  }
}

function openEditProfileModal(user) {
  document.getElementById('editDisplayName').value = user.display_name || '';
  document.getElementById('editBio').value = user.bio || '';
  document.getElementById('editLocation').value = user.location || '';
  document.getElementById('editAvatarUrl').value = user.avatar_url || '';
  state.selectedAccent = user.accent_color || '#2563eb';
  document.querySelectorAll('#accentSwatches .swatch').forEach((s) => {
    s.classList.toggle('selected', s.dataset.color === state.selectedAccent);
  });
  document.getElementById('editProfileError').classList.add('hidden');
  openModal('editProfileModal');
}

async function openConnectionsModal(username, type) {
  const title = type === 'followers' ? `Followers of @${username}` : `Following @${username}`;
  document.getElementById('connectionsModalTitle').textContent = title;
  const listEl = document.getElementById('connectionsList');
  listEl.innerHTML = '<p class="muted-sm">Loading...</p>';
  openModal('connectionsModal');

  const data = await api(`/api/users/${encodeURIComponent(username)}/${type}`);
  if (!data.users.length) {
    listEl.innerHTML = `<p class="muted-sm">No ${type} yet.</p>`;
    return;
  }

  listEl.innerHTML = data.users
    .map((u) => {
      const isSelf = state.currentUser && state.currentUser.id === u.id;
      return `
        <div class="person-row">
          <div class="person-main" data-open-profile="${escapeHtml(u.username)}">
            ${renderAvatar(u, 'avatar-sm')}
            <div class="person-text">
              <div class="person-name">${escapeHtml(u.display_name)}</div>
              <div class="person-handle">@${escapeHtml(u.username)}</div>
            </div>
          </div>
          ${!isSelf ? `
            <button class="btn btn-outline btn-xs ${u.is_following ? 'following' : ''}" data-follow-user="${escapeHtml(u.username)}" type="button">
              ${u.is_following ? 'Following' : 'Follow'}
            </button>
          ` : ''}
        </div>
      `;
    })
    .join('');
}

// ================= SIDEBAR (SUGGESTIONS, TRENDING, SEARCH) =================
async function loadSidebarData() {
  try {
    const [suggData, trendData] = await Promise.all([
      api('/api/users/suggestions'),
      api('/api/trending'),
    ]);

    const suggEl = document.getElementById('suggestionsList');
    suggEl.innerHTML = suggData.users.length
      ? suggData.users
          .map(
            (u) => `
          <div class="person-row">
            <div class="person-main" data-open-profile="${escapeHtml(u.username)}">
              ${renderAvatar(u, 'avatar-sm')}
              <div class="person-text">
                <div class="person-name">${escapeHtml(u.display_name)}</div>
                <div class="person-handle">@${escapeHtml(u.username)}</div>
              </div>
            </div>
            <button class="btn btn-outline btn-xs ${u.is_following ? 'following' : ''}" data-follow-user="${escapeHtml(u.username)}" type="button">
              ${u.is_following ? 'Following' : 'Follow'}
            </button>
          </div>
        `
          )
          .join('')
      : '<p class="muted-sm">No suggestions right now.</p>';

    const trendEl = document.getElementById('trendingList');
    trendEl.innerHTML = trendData.tags.length
      ? trendData.tags
          .map(
            (t) => `
          <button class="trending-item" data-tag="${escapeHtml(t.tag.slice(1))}" type="button">
            <span class="trending-tag">${escapeHtml(t.tag)}</span>
            <span class="trending-count">${t.count} post${t.count === 1 ? '' : 's'}</span>
          </button>
        `
          )
          .join('')
      : '<p class="muted-sm">Use #hashtags in posts to start trends.</p>';
  } catch (err) {
    console.error('Sidebar load error:', err);
  }
}

let searchDebounce;
function handleSearchInput(val) {
  state.searchQuery = val.trim();
  state.activeTag = '';
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(async () => {
    const usersCard = document.getElementById('searchUsersCard');
    const usersList = document.getElementById('searchUsersList');
    if (state.searchQuery) {
      const data = await api(`/api/users/search?q=${encodeURIComponent(state.searchQuery)}`);
      if (data.users.length) {
        usersList.innerHTML = data.users
          .map(
            (u) => `
            <div class="person-row">
              <div class="person-main" data-open-profile="${escapeHtml(u.username)}">
                ${renderAvatar(u, 'avatar-sm')}
                <div class="person-text">
                  <div class="person-name">${escapeHtml(u.display_name)}</div>
                  <div class="person-handle">@${escapeHtml(u.username)}</div>
                </div>
              </div>
            </div>
          `
          )
          .join('');
        usersCard.classList.remove('hidden');
      } else {
        usersCard.classList.add('hidden');
      }
    } else {
      usersCard.classList.add('hidden');
    }

    if (state.view !== 'feed') {
      await navigateToFeed('explore');
    } else {
      await loadFeed();
    }
  }, 220);
}

// ================= EVENT DELEGATION & ACTIONS =================
async function toggleLike(postId) {
  if (!state.currentUser) {
    openAuthModal('login');
    return;
  }
  const data = await api(`/api/posts/${postId}/like`, { method: 'POST' });
  const card = document.querySelector(`.post-card[data-post-id="${postId}"]`);
  if (card) {
    const btn = card.querySelector('.like-btn');
    btn.classList.toggle('liked', data.liked);
    btn.querySelector('.like-count').textContent = data.likes_count;
  }
}

async function toggleFollow(username) {
  if (!state.currentUser) {
    openAuthModal('login');
    return;
  }
  const data = await api(`/api/users/${encodeURIComponent(username)}/follow`, {
    method: 'POST',
  });
  showToast(data.following ? `Following @${username}` : `Unfollowed @${username}`);
  await Promise.all([refreshActiveView(), loadSidebarData()]);
}

async function toggleCommentsDrawer(postId) {
  if (state.openComments.has(postId)) {
    state.openComments.delete(postId);
    const drawer = document.querySelector(`[data-comments-drawer="${postId}"]`);
    if (drawer) drawer.classList.add('hidden');
    return;
  }
  state.openComments.add(postId);
  const data = await api(`/api/posts/${postId}/comments`);
  state.commentsByPost.set(postId, data.comments);
  const post = state.posts.find((p) => p.id === postId);
  const drawer = document.querySelector(`[data-comments-drawer="${postId}"]`);
  if (drawer && post) {
    drawer.querySelector('.comments-items').innerHTML = data.comments
      .map((c) => buildCommentHtml(c, post.user_id))
      .join('');
    drawer.classList.remove('hidden');
  }
}

function setupEventListeners() {
  document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);
  document.getElementById('mobileThemeBtn').addEventListener('click', toggleTheme);
  document.getElementById('brandLink').addEventListener('click', (e) => {
    e.preventDefault();
    state.activeTag = '';
    state.searchQuery = '';
    document.getElementById('searchInput').value = '';
    navigateToFeed('explore');
  });

  document.getElementById('railComposeBtn').addEventListener('click', () => {
    if (!state.currentUser) {
      openAuthModal('login');
      return;
    }
    if (state.view !== 'feed') {
      navigateToFeed('explore').then(() => document.getElementById('postContentInput').focus());
    } else {
      document.getElementById('postContentInput').focus();
    }
  });

  document.getElementById('guestSignInBtn').addEventListener('click', () => openAuthModal('login'));

  // Left & mobile nav
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.nav;
      if (target === 'profile') navigateToProfile();
      else navigateToFeed(target);
    });
  });

  // Feed tabs
  document.querySelectorAll('[data-feed-tab]').forEach((btn) => {
    btn.addEventListener('click', () => navigateToFeed(btn.dataset.feedTab));
  });

  // Profile tabs
  document.querySelectorAll('[data-profile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.profileTab = btn.dataset.profileTab;
      document.querySelectorAll('[data-profile-tab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.profileTab === state.profileTab);
      });
      loadProfileView();
    });
  });

  document.getElementById('profileBackBtn').addEventListener('click', () => {
    navigateToFeed(state.feedTab);
  });

  document.getElementById('clearFilterBtn').addEventListener('click', () => {
    state.activeTag = '';
    state.searchQuery = '';
    document.getElementById('searchInput').value = '';
    document.getElementById('searchUsersCard').classList.add('hidden');
    loadFeed();
  });

  document.getElementById('searchInput').addEventListener('input', (e) => {
    handleSearchInput(e.target.value);
  });

  // Composer
  const postInput = document.getElementById('postContentInput');
  const charCount = document.getElementById('postCharCount');
  postInput.addEventListener('input', () => {
    const len = postInput.value.length;
    charCount.textContent = `${len} / 500`;
    charCount.classList.toggle('warn', len >= 450);
  });

  document.getElementById('toggleImageInputBtn').addEventListener('click', () => {
    document.getElementById('imageUrlRow').classList.toggle('hidden');
  });

  document.getElementById('removeImageBtn').addEventListener('click', () => {
    document.getElementById('postImageInput').value = '';
    document.getElementById('imageUrlRow').classList.add('hidden');
  });

  document.getElementById('postForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const content = postInput.value.trim();
    const imageUrl = document.getElementById('postImageInput').value.trim();
    if (!content) return;
    try {
      await api('/api/posts', {
        method: 'POST',
        body: JSON.stringify({ content, image_url: imageUrl }),
      });
      postInput.value = '';
      document.getElementById('postImageInput').value = '';
      document.getElementById('imageUrlRow').classList.add('hidden');
      charCount.textContent = '0 / 500';
      showToast('Post published!');
      await Promise.all([loadFeed(), loadSidebarData()]);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Auth modal controls
  document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
  });

  document.querySelectorAll('.demo-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('loginIdentifier').value = chip.dataset.demoUser;
      document.getElementById('loginPassword').value = 'password123';
      document.getElementById('loginForm').requestSubmit();
    });
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('loginError');
    errEl.classList.add('hidden');
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: document.getElementById('loginIdentifier').value,
          password: document.getElementById('loginPassword').value,
        }),
      });
      state.currentUser = data.user;
      closeModal('authModal');
      renderAuthShell();
      showToast(`Signed in as @${data.user.username}`);
      await Promise.all([refreshActiveView(), loadSidebarData()]);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('registerError');
    errEl.classList.add('hidden');
    try {
      const data = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('regUsername').value,
          display_name: document.getElementById('regDisplayName').value,
          email: document.getElementById('regEmail').value,
          password: document.getElementById('regPassword').value,
        }),
      });
      state.currentUser = data.user;
      closeModal('authModal');
      renderAuthShell();
      showToast(`Welcome to Pulse, @${data.user.username}!`);
      await Promise.all([refreshActiveView(), loadSidebarData()]);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Edit profile form
  document.querySelectorAll('#accentSwatches .swatch').forEach((s) => {
    s.addEventListener('click', () => {
      state.selectedAccent = s.dataset.color;
      document.querySelectorAll('#accentSwatches .swatch').forEach((other) => {
        other.classList.toggle('selected', other === s);
      });
    });
  });

  document.getElementById('editProfileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('editProfileError');
    errEl.classList.add('hidden');
    try {
      const data = await api('/api/users/me', {
        method: 'PUT',
        body: JSON.stringify({
          display_name: document.getElementById('editDisplayName').value,
          bio: document.getElementById('editBio').value,
          location: document.getElementById('editLocation').value,
          avatar_url: document.getElementById('editAvatarUrl').value,
          accent_color: state.selectedAccent,
        }),
      });
      state.currentUser = data.user;
      closeModal('editProfileModal');
      renderAuthShell();
      showToast('Profile updated');
      await loadProfileView();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Edit post form
  document.getElementById('editPostForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('editPostError');
    errEl.classList.add('hidden');
    const postId = document.getElementById('editPostId').value;
    try {
      await api(`/api/posts/${postId}`, {
        method: 'PUT',
        body: JSON.stringify({
          content: document.getElementById('editPostContent').value,
          image_url: document.getElementById('editPostImage').value,
        }),
      });
      closeModal('editPostModal');
      showToast('Post updated');
      await refreshActiveView();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // Modal close buttons & backdrop clicks
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  // Global click delegation for dynamic feed/profile/sidebar items
  document.addEventListener('click', async (e) => {
    const profileTrigger = e.target.closest('[data-open-profile]');
    if (profileTrigger) {
      closeModal('connectionsModal');
      navigateToProfile(profileTrigger.dataset.openProfile);
      return;
    }

    const mention = e.target.closest('.mention-link');
    if (mention) {
      navigateToProfile(mention.dataset.username);
      return;
    }

    const tagTrigger = e.target.closest('[data-tag]');
    if (tagTrigger) {
      state.activeTag = tagTrigger.dataset.tag;
      state.searchQuery = '';
      document.getElementById('searchInput').value = '';
      await navigateToFeed('explore');
      return;
    }

    const likeBtn = e.target.closest('[data-like-post]');
    if (likeBtn) {
      try {
        await toggleLike(Number(likeBtn.dataset.likePost));
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const followBtn = e.target.closest('[data-follow-user]');
    if (followBtn) {
      try {
        await toggleFollow(followBtn.dataset.followUser);
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const commentsBtn = e.target.closest('[data-toggle-comments]');
    if (commentsBtn) {
      await toggleCommentsDrawer(Number(commentsBtn.dataset.toggleComments));
      return;
    }

    const editPostBtn = e.target.closest('[data-edit-post]');
    if (editPostBtn) {
      const postId = Number(editPostBtn.dataset.editPost);
      const post = state.posts.find((p) => p.id === postId);
      if (post) {
        document.getElementById('editPostId').value = post.id;
        document.getElementById('editPostContent').value = post.content;
        document.getElementById('editPostImage').value = post.image_url || '';
        document.getElementById('editPostError').classList.add('hidden');
        openModal('editPostModal');
      }
      return;
    }

    const deletePostBtn = e.target.closest('[data-delete-post]');
    if (deletePostBtn) {
      const postId = Number(deletePostBtn.dataset.deletePost);
      await api(`/api/posts/${postId}`, { method: 'DELETE' });
      showToast('Post deleted');
      await Promise.all([refreshActiveView(), loadSidebarData()]);
      return;
    }

    const deleteCommentBtn = e.target.closest('[data-delete-comment]');
    if (deleteCommentBtn) {
      const commentId = Number(deleteCommentBtn.dataset.deleteComment);
      const data = await api(`/api/comments/${commentId}`, { method: 'DELETE' });
      const postId = data.post_id;
      const existing = state.commentsByPost.get(postId) || [];
      state.commentsByPost.set(
        postId,
        existing.filter((c) => c.id !== commentId)
      );
      const post = state.posts.find((p) => p.id === postId);
      const card = document.querySelector(`.post-card[data-post-id="${postId}"]`);
      if (card && post) {
        card.querySelector('.comment-count').textContent = data.comments_count;
        card.querySelector('.comments-items').innerHTML = state.commentsByPost
          .get(postId)
          .map((c) => buildCommentHtml(c, post.user_id))
          .join('');
      }
      showToast('Comment removed');
      return;
    }

    const connBtn = e.target.closest('[data-open-connections]');
    if (connBtn) {
      openConnectionsModal(connBtn.dataset.username, connBtn.dataset.openConnections);
    }
  });

  // Global comment form submission delegation
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-comment-form]');
    if (!form) return;
    e.preventDefault();
    if (!state.currentUser) {
      openAuthModal('login');
      return;
    }
    const postId = Number(form.dataset.commentForm);
    const input = form.querySelector('input');
    const content = input.value.trim();
    if (!content) return;

    try {
      const data = await api(`/api/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      input.value = '';
      const existing = state.commentsByPost.get(postId) || [];
      existing.push(data.comment);
      state.commentsByPost.set(postId, existing);
      const post = state.posts.find((p) => p.id === postId);
      const card = document.querySelector(`.post-card[data-post-id="${postId}"]`);
      if (card && post) {
        card.querySelector('.comment-count').textContent = data.comments_count;
        card.querySelector('.comments-items').innerHTML = existing
          .map((c) => buildCommentHtml(c, post.user_id))
          .join('');
      }
    } catch (err) {
      showToast(err.message);
    }
  });
}

// ================= BOOT =================
(async function init() {
  initTheme();
  setupEventListeners();
  await loadSession();
  await Promise.all([navigateToFeed('explore'), loadSidebarData()]);
})();
