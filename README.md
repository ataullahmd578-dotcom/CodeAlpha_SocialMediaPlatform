# Pulse — Mini Social Media Platform

A full-stack mini social media application built with **HTML, CSS, Vanilla JavaScript**, **Express.js**, and **SQLite** (`node:sqlite`).

## Features
- **User Profiles & Auth**: Registration, login/logout with `scrypt`-hashed passwords and HTTP-only session cookies, editable display name, bio, location, avatar URL, accent color, and follower/following modals.
- **Posts & Comments**: Create, edit, and delete posts (with optional image URL, `#hashtag` linking, and `@mention` linking); expand inline comment threads to post and delete comments.
- **Like & Follow System**: Toggle likes on posts, follow/unfollow users, view a personalized **Following** feed or global **For You** feed, browse **Who to follow** suggestions, and filter by search or **Trending topics**.
- **Light & Dark Theme**: Persistent theme switcher with responsive desktop/mobile layouts.

## Database Schema (`data/social.db`)
- `users` — accounts, profile metadata, hashed passwords
- `sessions` — session tokens with expiration
- `posts` — user posts, optional image URLs, timestamps
- `comments` — post comments linked to posts and users
- `likes` — composite `(user_id, post_id)` join table
- `follows` — composite `(follower_id, following_id)` join table with self-follow constraint

## Running Locally
```bash
npm install
npm start
```
Open `http://localhost:3000` in your browser.

### Demo Accounts
All seeded demo accounts (`@alex`, `@maya`, `@devon`, `@sara`) use password `password123`, or click any quick-login chip in the Sign In modal.

## Running Tests
```bash
npm test
```
