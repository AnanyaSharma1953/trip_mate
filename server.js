const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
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

app.get('/api/bootstrap', async (req, res) => {
  try {
    const db = await readDb();
    res.json({
      profile: db.profile,
      trips: db.trips,
      matches: db.matches,
      chats: db.chats
    });
  } catch (error) {
    res.status(500).json({ error: 'Could not load data' });
  }
});

app.post('/api/trips', async (req, res) => {
  try {
    const db = await readDb();
    const payload = req.body || {};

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

    db.trips.unshift(trip);
    await writeDb(db);
    res.status(201).json(trip);
  } catch (error) {
    res.status(500).json({ error: 'Could not create trip' });
  }
});

app.post('/api/connections', async (req, res) => {
  try {
    const db = await readDb();
    const { matchId } = req.body || {};
    if (!matchId) {
      return res.status(400).json({ error: 'matchId is required' });
    }

    const match = db.matches.find((m) => m.id === matchId);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const exists = db.connections.find((c) => c.matchId === matchId);
    if (!exists) {
      db.connections.push({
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

app.post('/api/chats/:chatId/messages', async (req, res) => {
  try {
    const db = await readDb();
    const { chatId } = req.params;
    const { text } = req.body || {};

    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const chat = db.chats.find((c) => c.id === chatId);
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

app.put('/api/profile', async (req, res) => {
  try {
    const db = await readDb();
    const payload = req.body || {};

    db.profile = {
      ...db.profile,
      ...payload
    };

    await writeDb(db);
    res.json(db.profile);
  } catch (error) {
    res.status(500).json({ error: 'Could not update profile' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'ui.html'));
});

app.listen(PORT, () => {
  console.log(`TripMate server running at http://localhost:${PORT}`);
});
