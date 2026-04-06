const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret-in-production';
const DB_PATH = path.join(__dirname, 'data', 'db.json');

app.use(express.json());
app.use(express.static(__dirname));

async function readDb() {
  const raw = await fs.readFile(DB_PATH, 'utf8');
  return JSON.parse(raw);
}

async function writeDb(db) {
  await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2));
}

function createToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt
  };
}

function createBlankProfile(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    age: 22,
    location: '',
    memberSince: new Date().getFullYear(),
    bio: '',
    interests: [],
    travelStyle: 'Backpacker',
    budget: 0
  };
}

function ensureUserData(user) {
  if (!user.profile) {
    user.profile = createBlankProfile(user);
  } else {
    user.profile = {
      ...createBlankProfile(user),
      ...user.profile,
      id: user.id,
      name: user.name,
      email: user.email
    };
  }

  if (!Array.isArray(user.trips)) {
    user.trips = [];
  }

  if (!Array.isArray(user.chats)) {
    user.chats = [];
  }

  if (!Array.isArray(user.connections)) {
    user.connections = [];
  }

  if (!Array.isArray(user.matches)) {
    user.matches = [];
  }
}

async function ensureDbShape() {
  const db = await readDb();
  let changed = false;

  if (!Array.isArray(db.users)) {
    db.users = [];
    changed = true;
  }

  if (!Array.isArray(db.connections)) {
    db.connections = [];
    changed = true;
  }

  const filteredUsers = db.users.filter((user) => user.email !== 'demo@tripmate.local');
  if (filteredUsers.length !== db.users.length) {
    db.users = filteredUsers;
    changed = true;
  }

  for (const user of db.users) {
    const before = JSON.stringify(user);
    ensureUserData(user);
    if (before !== JSON.stringify(user)) {
      changed = true;
    }
  }

  if (changed) {
    await writeDb(db);
  }
}

async function requireAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    const [scheme, token] = auth.split(' ');
    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const payload = jwt.verify(token, JWT_SECRET);
    req.userId = payload.sub;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

app.post('/api/auth/signup', async (req, res) => {
  try {
    const db = await readDb();
    const { name, email, password } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'name, email and password are required' });
    }

    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const exists = db.users.find((u) => u.email === normalizedEmail);
    if (exists) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const user = {
      id: `u${Date.now()}`,
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash: await bcrypt.hash(password, 10),
      createdAt: new Date().toISOString(),
      profile: {
        id: `p${Date.now()}`,
        name: String(name).trim(),
        email: normalizedEmail,
        age: 22,
        location: '',
        memberSince: new Date().getFullYear(),
        bio: '',
        interests: [],
        travelStyle: 'Backpacker',
        budget: 0
      },
      trips: [],
      chats: [],
      connections: [],
      matches: []
    };

    db.users.push(user);
    await writeDb(db);

    const token = createToken(user);
    return res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (error) {
    return res.status(500).json({ error: 'Could not create account' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const db = await readDb();
    const { email, password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = db.users.find((u) => u.email === normalizedEmail);
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = createToken(user);
    return res.json({ token, user: sanitizeUser(user) });
  } catch (error) {
    return res.status(500).json({ error: 'Could not log in' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const db = await readDb();
    const user = db.users.find((u) => u.id === req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.json({ user: sanitizeUser(user) });
  } catch (error) {
    return res.status(500).json({ error: 'Could not load user' });
  }
});

app.get('/api/bootstrap', requireAuth, async (req, res) => {
  try {
    const db = await readDb();
    const user = db.users.find((u) => u.id === req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    ensureUserData(user);
    res.json({
      profile: user.profile,
      trips: user.trips,
      matches: db.matches,
      chats: user.chats,
      connections: user.connections,
      user: sanitizeUser(user)
    });
  } catch (error) {
    res.status(500).json({ error: 'Could not load data' });
  }
});

app.post('/api/trips', requireAuth, async (req, res) => {
  try {
    const db = await readDb();
    const user = db.users.find((u) => u.id === req.userId);
    const payload = req.body || {};

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (!payload.destination || !payload.startDate || !payload.endDate) {
      return res.status(400).json({ error: 'destination, startDate and endDate are required' });
    }

    const trip = {
      id: `t${Date.now()}`,
      title: payload.title || `${payload.destination} Trip`,
      destination: payload.destination,
      dateLabel: `${payload.startDate} – ${payload.endDate}`,
      days: Number(payload.days || 1),
      budget: Number(payload.budget || 0),
      status: 'Planning',
      emoji: payload.emoji || '✈️',
      companions: 1,
      tags: Array.isArray(payload.interests) ? payload.interests.slice(0, 2) : []
    };

    ensureUserData(user);
    user.trips.unshift(trip);
    await writeDb(db);
    res.status(201).json(trip);
  } catch (error) {
    res.status(500).json({ error: 'Could not create trip' });
  }
});

app.post('/api/connections', requireAuth, async (req, res) => {
  try {
    const db = await readDb();
    const user = db.users.find((u) => u.id === req.userId);
    const { matchId } = req.body || {};
    if (!matchId) {
      return res.status(400).json({ error: 'matchId is required' });
    }

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const match = db.matches.find((m) => m.id === matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    ensureUserData(user);
    const exists = user.connections.find((c) => c.matchId === matchId);
    if (!exists) {
      user.connections.push({
        matchId,
        name: match.name,
        connectedAt: new Date().toISOString()
      });
      await writeDb(db);
    }

    res.status(201).json({ ok: true, name: match.name });
  } catch (error) {
    res.status(500).json({ error: 'Could not send connection request' });
  }
});

app.post('/api/chats/:chatId/messages', requireAuth, async (req, res) => {
  try {
    const db = await readDb();
    const user = db.users.find((u) => u.id === req.userId);
    const { chatId } = req.params;
    const { text } = req.body || {};

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    ensureUserData(user);
    const chat = user.chats.find((c) => c.id === chatId);
    if (!chat) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    const now = new Date();
    const message = {
      from: 'me',
      text: text.trim(),
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    };

    chat.messages.push(message);
    await writeDb(db);
    res.status(201).json(message);
  } catch (error) {
    res.status(500).json({ error: 'Could not send message' });
  }
});

app.put('/api/profile', requireAuth, async (req, res) => {
  try {
    const db = await readDb();
    const user = db.users.find((u) => u.id === req.userId);
    const payload = req.body || {};

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    ensureUserData(user);

    user.profile = {
      ...user.profile,
      ...payload
    };

    if (payload.name) {
      user.name = String(payload.name).trim();
      user.profile.name = user.name;
    }

    await writeDb(db);
    res.json(user.profile);
  } catch (error) {
    res.status(500).json({ error: 'Could not update profile' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'ui.html'));
});

ensureDbShape()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`TripMate server running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error('Server startup failed:', error.message);
    process.exit(1);
  });
