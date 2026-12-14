import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { MongoClient, ObjectId } from 'mongodb';

const app  = express();
const PORT = process.env.PORT || 3001;
const URI  = process.env.MONGO_URI || 'mongodb+srv://pachgharenishad05_db_user:lh6Ot9GGKnbFlnvj@cluster0.25awifo.mongodb.net/friendship_story?retryWrites=true&w=majority';

app.use(cors({ origin: true }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// URL normalizer & no-cache headers for live multi-device sync
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  if (req.url && !req.url.startsWith('/api') && !req.url.startsWith('/favicon')) {
    req.url = '/api' + req.url;
  }
  next();
});

// ── Health check ──
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/health', (_req, res) => res.json({ ok: true }));

let db;
let timelineSeedPromise = null;
let legacyMemoriesCleaned = false;

async function connectDb() {
  const client = new MongoClient(URI);
  await client.connect();
  db = client.db('friendship_story');
  console.log('✅  MongoDB connected →', db.databaseName);

  // Ensure memories collection is created in MongoDB Atlas Data Explorer
  const cols = await db.listCollections({ name: 'memories' }).toArray();
  if (cols.length === 0) {
    await db.createCollection('memories');
    console.log('✨  Created memories collection in friendship_story database!');
  }
}

function getCollection(name) {
  if (!db) throw new Error('DB not ready');
  return db.collection(name);
}

function toClient(doc) {
  if (!doc) return doc;
  const { _id, ...rest } = doc;
  return { id: doc.id || _id.toString(), ...rest };
}

function makeQuery(id) {
  if (!id) return { _id: null };
  const strId = String(id);
  if (ObjectId.isValid(strId)) {
    return { $or: [{ _id: new ObjectId(strId) }, { id: strId }, { _id: strId }] };
  }
  return { $or: [{ id: strId }, { _id: strId }] };
}

// ── Timeline ──
const SEED_TIMELINE = [
  { title: 'First Sorry', emoji: '🥺', date: '2026-07-14', text: 'I knew I was wrong, so I made you a little coding website to say sorry. I\'ve never had an ego with you; losing you matters more.' },
  { title: 'First Chat', emoji: '💬', date: '2025-09-20', text: 'It all started with one random mention about a BMW drift, and somehow that one little moment turned into a journey this thrilling.' },
  { title: 'First Meet', emoji: '✨', date: '2026-05-22', text: 'I was so nervous when I first met you, but somehow that nervous day turned into memories we\'re still making together.' },
  { title: 'First Hangout', emoji: '☕', date: '2026-05-22', text: 'My first and favourite hangout singing our hearts out, enjoying every little moment, and somehow making memories we\'re still making today.' },
  { title: 'Best Memory (so far)', emoji: '❤️', date: '2026-05-22', text: 'For me, every memory with you is a best memory and there is no so far about it. It is infinity.' },
  { title: 'First Photo', emoji: '📸', date: '2026-07-03', text: 'Our first photo was actually from our second meet both in our Brazil T-shirts, capturing a moment that somehow became one of my favourite pictures of us.' },
  { title: 'First Fight', emoji: '😭', date: '2026-08-03', text: 'I still remember that day, and I know I was wrong. I\'m truly sorry, yaar. Both our fights taught me a lot not just about my mistakes, but about how much this friendship really means to me.' },
];

app.get('/api/timeline', async (_req, res) => {
  try {
    const col = getCollection('timeline_events');
    let docs = await col.find({}).sort({ date: 1 }).toArray();

    if (docs.length === 0) {
      if (!timelineSeedPromise) {
        timelineSeedPromise = (async () => {
          const existing = await col.countDocuments();
          if (existing === 0) {
            console.log('🌱 Seeding timeline_events in MongoDB...');
            const seedDocs = SEED_TIMELINE.map((item) => ({ ...item, createdAt: new Date() }));
            await col.insertMany(seedDocs);
          }
        })().finally(() => {
          timelineSeedPromise = null;
        });
      }
      await timelineSeedPromise;
      docs = await col.find({}).sort({ date: 1 }).toArray();
    }

    res.json(docs.map(toClient));
  } catch (e) {
    console.error('[API Error GET /api/timeline]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/timeline', async (req, res) => {
  try {
    const { _id, id: _fId, ...rest } = req.body || {};
    if (!rest.title || !String(rest.title).trim() || !rest.date) {
      return res.status(400).json({ error: 'Title and date are required.' });
    }
    const doc = {
      ...rest,
      title: String(rest.title).trim(),
      text: String(rest.text || '').trim(),
      emoji: rest.emoji || '✨',
      createdAt: new Date(),
    };
    const result = await getCollection('timeline_events').insertOne(doc);
    res.status(201).json(toClient({ _id: result.insertedId, ...doc }));
  } catch (e) {
    console.error('[API Error POST /api/timeline]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/timeline/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { _id, id: _fId, ...updates } = req.body;
    const result = await getCollection('timeline_events').findOneAndUpdate(
      makeQuery(id),
      { $set: { ...updates, updatedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.json(toClient(result));
  } catch (e) {
    console.error('[API Error PUT /api/timeline/:id]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/timeline/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await getCollection('timeline_events').deleteOne(makeQuery(id));
    res.json({ ok: true });
  } catch (e) {
    console.error('[API Error DELETE /api/timeline/:id]:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Memories ──
app.get('/api/memories', async (_req, res) => {
  try {
    const col = getCollection('memories');
    if (!legacyMemoriesCleaned) {
      legacyMemoriesCleaned = true;
      await col.deleteMany({ id: { $in: ['m1', 'm2', 'm3'] } }).catch(() => {});
    }
    const docs = await col.find({}).sort({ createdAt: -1 }).toArray();
    res.json(docs.map(toClient));
  } catch (e) {
    console.error('[API Error GET /api/memories]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/memories', async (req, res) => {
  try {
    const body = req.body || {};
    const caption = String(body.caption || '').trim();
    if (!caption) {
      return res.status(400).json({ error: 'Caption is required.' });
    }
    const doc = {
      caption,
      date: body.date || new Date().toISOString().split('T')[0],
      category: body.category || 'Random Moments',
      image: body.image || '',
      video: body.video || '',
      mediaType: body.mediaType || (body.video ? 'video' : body.image ? 'image' : 'image'),
      thumbnail: body.thumbnail || body.image || '',
      addedBy: body.addedBy || 'Nishad',
      createdAt: new Date(),
    };
    if (body.id) doc.id = body.id;

    const result = await getCollection('memories').insertOne(doc);
    console.log('✅ Memory saved to MongoDB Atlas:', result.insertedId);
    res.status(201).json(toClient({ _id: result.insertedId, ...doc }));
  } catch (e) {
    console.error('[API Error POST /api/memories]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/memories/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await getCollection('memories').deleteOne(makeQuery(id));
    res.json({ ok: true });
  } catch (e) {
    console.error('[API Error DELETE /api/memories/:id]:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Quiz ──
app.get('/api/quiz', async (_req, res) => {
  try {
    const docs = await getCollection('quiz_questions')
      .find({})
      .sort({ createdAt: 1 })
      .toArray();
    res.json(docs.map(toClient));
  } catch (e) {
    console.error('[API Error GET /api/quiz]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/quiz', async (req, res) => {
  try {
    const { _id, id: _fId, ...rest } = req.body || {};
    if (!rest.question || !Array.isArray(rest.options) || rest.options.length < 2 || !rest.answer) {
      return res.status(400).json({ error: 'Question, at least 2 options, and answer are required.' });
    }
    const doc = { ...rest, createdAt: new Date() };
    const result = await getCollection('quiz_questions').insertOne(doc);
    res.status(201).json(toClient({ _id: result.insertedId, ...doc }));
  } catch (e) {
    console.error('[API Error POST /api/quiz]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/quiz/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { _id, id: _fId, ...updates } = req.body;
    const result = await getCollection('quiz_questions').findOneAndUpdate(
      makeQuery(id),
      { $set: { ...updates, updatedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.json(toClient(result));
  } catch (e) {
    console.error('[API Error PUT /api/quiz/:id]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/quiz/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await getCollection('quiz_questions').deleteOne(makeQuery(id));
    res.json({ ok: true });
  } catch (e) {
    console.error('[API Error DELETE /api/quiz/:id]:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Guess Photo ──
app.get('/api/guess-photo', async (_req, res) => {
  try {
    const docs = await getCollection('guess_photo_rounds')
      .find({})
      .sort({ createdAt: 1 })
      .toArray();
    res.json(docs.map(toClient));
  } catch (e) {
    console.error('[API Error GET /api/guess-photo]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/guess-photo', async (req, res) => {
  try {
    const { _id, id: _fId, ...rest } = req.body || {};
    if (!Array.isArray(rest.options) || rest.options.length < 2 || !rest.answer) {
      return res.status(400).json({ error: 'At least 2 options and an answer are required.' });
    }
    const doc = { ...rest, createdAt: new Date() };
    const result = await getCollection('guess_photo_rounds').insertOne(doc);
    res.status(201).json(toClient({ _id: result.insertedId, ...doc }));
  } catch (e) {
    console.error('[API Error POST /api/guess-photo]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/guess-photo/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { _id, id: _fId, ...updates } = req.body;
    const result = await getCollection('guess_photo_rounds').findOneAndUpdate(
      makeQuery(id),
      { $set: { ...updates, updatedAt: new Date() } },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Not found' });
    res.json(toClient(result));
  } catch (e) {
    console.error('[API Error PUT /api/guess-photo/:id]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/guess-photo/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await getCollection('guess_photo_rounds').deleteOne(makeQuery(id));
    res.json({ ok: true });
  } catch (e) {
    console.error('[API Error DELETE /api/guess-photo/:id]:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Game Scores ──
app.get('/api/scores', async (_req, res) => {
  try {
    const docs = await getCollection('game_scores')
      .find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    res.json(docs.map(toClient));
  } catch (e) {
    console.error('[API Error GET /api/scores]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/scores', async (req, res) => {
  try {
    const { _id, id: _fId, ...rest } = req.body || {};
    const doc = { ...rest, createdAt: new Date() };
    const result = await getCollection('game_scores').insertOne(doc);
    res.status(201).json(toClient({ _id: result.insertedId, ...doc }));
  } catch (e) {
    console.error('[API Error POST /api/scores]:', e);
    res.status(500).json({ error: e.message });
  }
});

// JSON error middleware
app.use((err, _req, res, _next) => {
  console.error('[API Unhandled Error]:', err);
  res.status(500).json({ error: err?.message || 'Internal server error' });
});

// ── Start ──
connectDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`🚀 Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ Could not connect to MongoDB:', err.message);
    process.exit(1);
  });
