// Astra — user accounts and per-user preferences

import { dbGet, dbGetAll, dbPut, dbDelete, dbGetAllByIndex } from './db.js';
import { sha256, uid } from './util.js';

export const AVATAR_COLORS = ['#19b3a6', '#5b6cf0', '#e8456b', '#f59e0b', '#8b5cf6', '#0ea5e9', '#22a06b', '#e5484d'];

export const DEFAULT_PREFS = {
  dark: false,
  accent: '#19b3a6',
  wallpaper: 'aurora',
  customWallpaper: null,
  dock: ['files', 'browser', 'terminal', 'editor', 'photos', 'music', 'calendar', 'settings'],
  browserHome: 'astra://start',
  searchEngine: 'google',
  blockPopups: true,
  blockTrackers: true,
  bookmarks: [
    { title: 'Wikipedia', url: 'https://en.wikipedia.org' },
    { title: 'OpenStreetMap', url: 'https://www.openstreetmap.org/export/embed.html?bbox=-74.1%2C40.6%2C-73.8%2C40.9&layer=mapnik' },
    { title: 'MIT App Inventor', url: 'https://appinventor.mit.edu' },
  ],
  events: [],
  worldClocks: ['America/New_York', 'Europe/London', 'Asia/Tokyo'],
};

function hashPassword(salt, password) {
  return sha256(salt + ':astra:' + password);
}

export async function listUsers() {
  const users = await dbGetAll('users');
  return users.sort((a, b) => a.created - b.created);
}

export function cleanUsername(name) {
  return String(name || '').trim().toLowerCase();
}

export function checkUsername(name) {
  if (!name) return 'Choose a username.';
  if (!/^[a-z0-9._-]{2,24}$/.test(name)) return 'Usernames use 2–24 lowercase letters, numbers, dots, dashes or underscores.';
  return null;
}

export async function createUser({ username, displayName, password }) {
  username = cleanUsername(username);
  const err = checkUsername(username);
  if (err) throw new Error(err);
  if (!displayName || !displayName.trim()) throw new Error('Enter your name.');
  if (!password || password.length < 4) throw new Error('Use a password with at least 4 characters.');
  if (await dbGet('users', username)) throw new Error('That username is already taken.');
  const existing = await listUsers();
  const salt = uid();
  const user = {
    username,
    displayName: displayName.trim().slice(0, 40),
    salt,
    hash: hashPassword(salt, password),
    color: AVATAR_COLORS[existing.length % AVATAR_COLORS.length],
    created: Date.now(),
  };
  await dbPut('users', user);
  await dbPut('prefs', { username, ...JSON.parse(JSON.stringify(DEFAULT_PREFS)) });
  return user;
}

export async function verifyPassword(username, password) {
  const user = await dbGet('users', username);
  if (!user) return null;
  return hashPassword(user.salt, password) === user.hash ? user : null;
}

export async function changePassword(username, oldPassword, newPassword) {
  const user = await verifyPassword(username, oldPassword);
  if (!user) throw new Error('Your current password is wrong.');
  if (!newPassword || newPassword.length < 4) throw new Error('Use a new password with at least 4 characters.');
  user.salt = uid();
  user.hash = hashPassword(user.salt, newPassword);
  await dbPut('users', user);
}

export async function updateUser(user) {
  await dbPut('users', user);
}

export async function deleteUser(username) {
  const nodes = await dbGetAllByIndex('nodes', 'owner', username);
  for (const n of nodes) await dbDelete('nodes', n.id);
  await dbDelete('prefs', username);
  await dbDelete('users', username);
}

export async function loadPrefs(username) {
  const p = (await dbGet('prefs', username)) || { username };
  const merged = { ...JSON.parse(JSON.stringify(DEFAULT_PREFS)), ...p };
  return merged;
}

export async function savePrefs(prefs) {
  await dbPut('prefs', prefs);
}
