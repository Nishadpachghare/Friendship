import express from 'express';
import cors from 'cors';
import { MongoClient, ObjectId } from 'mongodb';

const app = express();
const URI = process.env.MONGO_URI || 'mongodb+srv://pachgharenishad05_db_user:lh6Ot9GGKnbFlnvj@cluster0.25awifo.mongodb.net/friendship_story?retryWrites=true&w=majority';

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

// ── Health check (NO DB DEPENDENCY FOR INSTANT 200 OK) ────────────────────────
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/health', (_req, res) => res.json({ ok: true }));

let cachedClient = null;
let db = null;
let dbPromise = null;
let timelineSeedPromise = null;
let legacyMemoriesCleaned = false;
let indexesEnsured = false;

async function getDb() {
  if (db) return db;
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    if (!cachedClient) {
      cachedClient = new MongoClient(URI, {
        maxPoolSize: 10,
        connectTimeoutMS: 10000,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
        tls: true,
        tlsAllowInvalidCertificates: true,
      });
    }

    try {
      await cachedClient.connect();
      db = cachedClient.db('friendship_story');
      console.log('✅ MongoDB connected in Vercel serverless handler →', db.databaseName);

      if (!indexesEnsured) {
        indexesEnsured = true;
        Promise.all([
          db.collection('memories').createIndex({ createdAt: -1 }),
          db.collection('memory_media').createIndex({ memoryId: 1, field: 1 }, { unique: true }),
          db.collection('timeline_events').createIndex({ date: 1 }),
          db.collection('game_scores').createIndex({ createdAt: -1 }),
        ]).catch(() => {});
      }

      return db;
    } catch (err) {
      console.error('MongoDB connection error, resetting client:', err);
      cachedClient = null;
      db = null;
      throw err;
    } finally {
      dbPromise = null;
    }
  })();

  return dbPromise;
}

app.use(async (_req, _res, next) => {
  try {
    await getDb();
    next();
  } catch (err) {
    console.error('MongoDB middleware connection error:', err);
    next(err);
  }
});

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
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/timeline/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await getCollection('timeline_events').deleteOne(makeQuery(id));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Memories ──
function sendDataUrl(res, dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return res.status(400).json({ error: 'Invalid media data' });
  const header = dataUrl.slice(5, commaIdx);
  const mime = header.split(';')[0] || 'application/octet-stream';
  const base64Data = dataUrl.slice(commaIdx + 1);
  const buffer = Buffer.from(base64Data, 'base64');
  res.removeHeader('Pragma');
  res.removeHeader('Expires');
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('CDN-Cache-Control', 'public, s-maxage=31536000, stale-while-revalidate=86400');
  res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=31536000, stale-while-revalidate=86400');
  return res.send(buffer);
}

async function fetchMemoriesList(database) {
  const col = database.collection('memories');
  if (!legacyMemoriesCleaned) {
    legacyMemoriesCleaned = true;
    await col.deleteMany({ id: { $in: ['m1', 'm2', 'm3'] } }).catch(() => {});
  }
  const docs = await col.aggregate([
    { $sort: { createdAt: -1 } },
    {
      $project: {
        caption: 1,
        date: 1,
        category: 1,
        mediaType: 1,
        addedBy: 1,
        createdAt: 1,
        id: 1,
        image: {
          $cond: [
            { $eq: [{ $substrBytes: [{ $ifNull: ['$image', ''] }, 0, 5] }, 'data:'] },
            '__INLINE__',
            { $ifNull: ['$image', ''] },
          ],
        },
        video: {
          $cond: [
            { $eq: [{ $substrBytes: [{ $ifNull: ['$video', ''] }, 0, 5] }, 'data:'] },
            '__INLINE__',
            { $ifNull: ['$video', ''] },
          ],
        },
        thumbnail: {
          $cond: [
            { $eq: [{ $substrBytes: [{ $ifNull: ['$thumbnail', ''] }, 0, 5] }, 'data:'] },
            '__INLINE__',
            { $ifNull: ['$thumbnail', ''] },
          ],
        },
      },
    },
  ]).toArray();

  return docs.map((doc) => {
    const clientDoc = toClient(doc);
    const refId = doc._id.toString();
    if (clientDoc.image === '__INLINE__') clientDoc.image = `/api/memories/${refId}/media/image`;
    if (clientDoc.video === '__INLINE__') clientDoc.video = `/api/memories/${refId}/media/video`;
    if (clientDoc.thumbnail === '__INLINE__') clientDoc.thumbnail = `/api/memories/${refId}/media/thumbnail`;
    return clientDoc;
  });
}

async function fetchTimelineList(database) {
  const col = database.collection('timeline_events');
  let docs = await col.find({}).sort({ date: 1 }).toArray();
  if (docs.length === 0) {
    if (!timelineSeedPromise) {
      timelineSeedPromise = (async () => {
        const existing = await col.countDocuments();
        if (existing === 0) {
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
  return docs.map(toClient);
}

app.get('/api/bootstrap', async (_req, res) => {
  try {
    const database = await getDb();
    const [memories, timeline, quiz, guessPhoto, scores] = await Promise.all([
      fetchMemoriesList(database),
      fetchTimelineList(database),
      database.collection('quiz_questions').find({}).sort({ createdAt: 1 }).toArray().then((d) => d.map(toClient)),
      database.collection('guess_photo_rounds').find({}).sort({ createdAt: 1 }).toArray().then((d) => d.map(toClient)),
      database.collection('game_scores').find({}).sort({ createdAt: -1 }).limit(50).toArray().then((d) => d.map(toClient)),
    ]);
    res.json({ memories, timeline, quiz, guessPhoto, scores });
  } catch (e) {
    console.error('[API GET /api/bootstrap Error]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/memories', async (_req, res) => {
  try {
    const database = await getDb();
    const list = await fetchMemoriesList(database);
    res.json(list);
  } catch (e) {
    console.error('[API GET /api/memories Error]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/memories/:id/media/:field', async (req, res) => {
  try {
    const { id, field } = req.params;
    if (!['image', 'thumbnail', 'video'].includes(field)) {
      return res.status(400).json({ error: 'Invalid media field' });
    }
    const database = await getDb();
    const mediaDoc = await database.collection('memory_media').findOne({
      memoryId: String(id),
      field,
    });
    let value = mediaDoc?.dataUrl || '';
    if (!value) {
      const memDoc = await database.collection('memories').findOne(makeQuery(id), {
        projection: { [field]: 1 },
      });
      value = memDoc?.[field] || '';
    }
    if (!value) return res.status(404).json({ error: 'Media not found' });
    if (value.startsWith('data:')) return sendDataUrl(res, value);
    if (value.startsWith('http://') || value.startsWith('https://')) return res.redirect(302, value);
    return res.status(404).json({ error: 'Media unavailable' });
  } catch (e) {
    console.error('[API GET /api/memories/:id/media/:field Error]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/memories', async (req, res) => {
  try {
    const database = await getDb();
    const body = req.body || {};
    const caption = String(body.caption || '').trim();
    if (!caption) {
      return res.status(400).json({ error: 'Caption is required.' });
    }

    const newId = new ObjectId();
    const idStr = newId.toString();
    let image = body.image || '';
    let video = body.video || '';
    let thumbnail = body.thumbnail || '';

    const mediaOps = [];
    if (typeof image === 'string' && image.startsWith('data:')) {
      const sameThumb = thumbnail === image;
      mediaOps.push({ memoryId: idStr, field: 'image', dataUrl: image, createdAt: new Date() });
      image = `/api/memories/${idStr}/media/image`;
      if (sameThumb) thumbnail = image;
    }
    if (typeof thumbnail === 'string' && thumbnail.startsWith('data:')) {
      mediaOps.push({ memoryId: idStr, field: 'thumbnail', dataUrl: thumbnail, createdAt: new Date() });
      thumbnail = `/api/memories/${idStr}/media/thumbnail`;
    }
    if (typeof video === 'string' && video.startsWith('data:')) {
      mediaOps.push({ memoryId: idStr, field: 'video', dataUrl: video, createdAt: new Date() });
      video = `/api/memories/${idStr}/media/video`;
    }
    if (mediaOps.length > 0) {
      await database.collection('memory_media').insertMany(mediaOps);
    }

    const doc = {
      _id: newId,
      caption,
      date: body.date || new Date().toISOString().split('T')[0],
      category: body.category || 'Random Moments',
      image,
      video,
      mediaType: body.mediaType || (video ? 'video' : 'image'),
      thumbnail: thumbnail || image || '',
      addedBy: body.addedBy || 'Nishad',
      createdAt: new Date(),
    };
    if (body.id) doc.id = body.id;

    await database.collection('memories').insertOne(doc);
    console.log('✅ Memory saved to MongoDB Atlas:', idStr);
    res.status(201).json(toClient(doc));
  } catch (e) {
    console.error('[API POST /api/memories Error]:', e);
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/memories/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const database = await getDb();
    const target = await database.collection('memories').findOne(makeQuery(id), { projection: { _id: 1, id: 1 } });
    await database.collection('memories').deleteOne(makeQuery(id));
    const mediaIds = [String(id)];
    if (target?._id) mediaIds.push(target._id.toString());
    if (target?.id) mediaIds.push(String(target.id));
    await database.collection('memory_media').deleteMany({ memoryId: { $in: mediaIds } }).catch(() => {});
    res.json({ ok: true });
  } catch (e) {
    console.error('[API DELETE /api/memories/:id Error]:', e);
    res.status(500).json({ error: e.message });
  }
});

// ── Quiz ──
app.get('/api/quiz', async (_req, res) => {
  try {
    const docs = await getCollection('quiz_questions').find({}).sort({ createdAt: 1 }).toArray();
    res.json(docs.map(toClient));
  } catch (e) {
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
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/quiz/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await getCollection('quiz_questions').deleteOne(makeQuery(id));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Guess Photo ──
app.get('/api/guess-photo', async (_req, res) => {
  try {
    const docs = await getCollection('guess_photo_rounds').find({}).sort({ createdAt: 1 }).toArray();
    res.json(docs.map(toClient));
  } catch (e) {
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
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/guess-photo/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await getCollection('guess_photo_rounds').deleteOne(makeQuery(id));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Scores ──
app.get('/api/scores', async (_req, res) => {
  try {
    const docs = await getCollection('game_scores').find({}).sort({ createdAt: -1 }).limit(50).toArray();
    res.json(docs.map(toClient));
  } catch (e) {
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
    res.status(500).json({ error: e.message });
  }
});

// JSON error middleware
app.use((err, _req, res, _next) => {
  console.error('[API Unhandled Error]:', err);
  res.status(500).json({ error: err?.message || 'Internal server error' });
});

export default app;
