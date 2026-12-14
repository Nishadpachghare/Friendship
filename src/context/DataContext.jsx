import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import {
  TIMELINE,
  MEMORIES,
  INSIDE_JOKES,
  FUTURE_MEMORIES,
} from "../data/seedData.js";
import { quizApi, guessPhotoApi, scoresApi, timelineApi, memoriesApi } from "../utils/api.js";
import {
  isLocalBlobUrl,
  LOCAL_BLOB_SCHEME,
  deleteBlobFromMediaDb,
  getBlobFromMediaDb,
  compressImageForMongo,
  uploadToCloudinary,
} from "../utils/cloudinary.js";

const DataContext = createContext(null);
const STORE_KEY = "ourstory_data_v1";
const DB_NAME = "ourstory_db_v1";
const DB_STORE = "kv";
const DB_KEY = "app_state";

// ─── Local IndexedDB helpers (for non-game data) ──────────────────────────────
function getDefaultStore() {
  return {
    timeline: [...TIMELINE].sort((a, b) => a.date.localeCompare(b.date)),
    memories: MEMORIES,
    jokes: INSIDE_JOKES,
    futureMemories: FUTURE_MEMORIES.map((title, i) => ({ id: "f" + i, title, done: false })),
    unlockedGames: [],
  };
}

function normalizeStore(saved) {
  const savedTimeline = Array.isArray(saved?.timeline) ? saved.timeline : [];
  const customTimeline = savedTimeline.filter(
    (item) => typeof item?.id === "string" && item.id.startsWith("t_"),
  );
  const rawMemories = Array.isArray(saved?.memories) ? saved.memories : [];
  const cleanMemories = rawMemories.filter(
    (m) => m && m.id !== "m1" && m.id !== "m2" && m.id !== "m3" && (!m?.caption || !m.caption.toLowerCase().includes("oiykjn"))
  );

  return {
    timeline: [...TIMELINE, ...customTimeline].sort((a, b) => a.date.localeCompare(b.date)),
    memories: cleanMemories,
    jokes: Array.isArray(saved?.jokes) ? saved.jokes : INSIDE_JOKES,
    futureMemories: Array.isArray(saved?.futureMemories)
      ? saved.futureMemories
      : FUTURE_MEMORIES.map((title, i) => ({ id: "f" + i, title, done: false })),
    unlockedGames: Array.isArray(saved?.unlockedGames) ? saved.unlockedGames : [],
  };
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readDbStore() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readonly");
    const req = tx.objectStore(DB_STORE).get(DB_KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function writeDbStore(value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).put(value, DB_KEY);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function clearDbStore() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).delete(DB_KEY);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function prepareMemoryForCloud(memory) {
  const payload = {
    caption: (memory.caption || "").trim(),
    date: memory.date || new Date().toISOString().split("T")[0],
    category: memory.category || "Random Moments",
    image: memory.image || "",
    video: memory.video || "",
    mediaType: memory.mediaType || (memory.video ? "video" : "image"),
    thumbnail: memory.thumbnail || "",
    addedBy: memory.addedBy || "Nishad",
  };

  if (isLocalBlobUrl(payload.image)) {
    const key = payload.image.slice(LOCAL_BLOB_SCHEME.length);
    const blob = await getBlobFromMediaDb(key);
    if (blob) {
      try {
        const up = await uploadToCloudinary(blob, { resourceType: "image" });
        payload.image = up.secure_url;
      } catch {
        payload.image = await compressImageForMongo(blob);
      }
    } else {
      payload.image = "";
    }
  } else if (payload.image.startsWith("data:image/") && payload.image.length > 900 * 1024) {
    payload.image = await compressImageForMongo(payload.image);
  }

  if (isLocalBlobUrl(payload.video)) {
    const key = payload.video.slice(LOCAL_BLOB_SCHEME.length);
    const blob = await getBlobFromMediaDb(key);
    if (blob) {
      try {
        const up = await uploadToCloudinary(blob, { resourceType: "video" });
        if (!up.storedLocally && up.secure_url && !isLocalBlobUrl(up.secure_url)) {
          payload.video = up.secure_url;
          if (up.thumbnail_url) payload.thumbnail = up.thumbnail_url;
        } else {
          return { skipReason: "Video stored locally on this device only (Cloudinary unavailable)." };
        }
      } catch {
        return { skipReason: "Video stored locally on this device only (Cloudinary unavailable)." };
      }
    } else {
      return { skipReason: "Local video blob missing on this device." };
    }
  }

  if (isLocalBlobUrl(payload.thumbnail)) {
    payload.thumbnail = payload.image || "";
  } else if (payload.thumbnail.startsWith("data:image/") && payload.thumbnail.length > 300 * 1024) {
    payload.thumbnail = await compressImageForMongo(payload.thumbnail, 250 * 1024);
  }

  return { payload };
}

// ─── Provider ─────────────────────────────────────────────────────────────────
export function DataProvider({ children }) {
  const [store, setStore] = useState(getDefaultStore);
  const [hydrated, setHydrated] = useState(false);

  // ── Game, Timeline & Memories data from MongoDB ──────────────────────────────
  const [quizQuestions, setQuizQuestions] = useState([]);
  const [guessPhotoRounds, setGuessPhotoRounds] = useState([]);
  const [gameScores, setGameScores] = useState([]);
  const [mongoTimeline, setMongoTimeline] = useState([]);
  const [mongoMemories, setMongoMemories] = useState([]);
  const [serverOnline, setServerOnline] = useState(true);
  const [syncError, setSyncError] = useState("");
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [gameDataLoading, setGameDataLoading] = useState(true);
  const syncingRef = useRef(false);

  // ── Hydrate local store (IndexedDB) ────────────────────────────────────────
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const fromDb = await readDbStore();
        if (fromDb && active) { setStore(normalizeStore(fromDb)); return; }

        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
          const normalized = normalizeStore(JSON.parse(raw));
          if (active) setStore(normalized);
          await writeDbStore(normalized);
        }
      } catch (e) {
        console.error("Could not read saved story data", e);
      } finally {
        if (active) setHydrated(true);
      }
    })();
    return () => { active = false; };
  }, []);

  // Persist local store changes
  useEffect(() => {
    if (!hydrated) return;
    writeDbStore(store).catch((e) => console.error("Could not persist story data", e));
  }, [store, hydrated]);

  // ── Fetch game data, timeline & memories from MongoDB Atlas ────────────────
  const refreshCloudData = useCallback(async (isInitial = false) => {
    if (isInitial) setGameDataLoading(true);

    try {
      const results = await Promise.allSettled([
        quizApi.getAll(),
        guessPhotoApi.getAll(),
        scoresApi.getAll(),
        timelineApi.getAll(),
        memoriesApi.getAll(),
      ]);

      const [quizRes, guessPhotoRes, scoresRes, timelineRes, memoriesRes] = results;
      let anySuccess = false;

      if (quizRes.status === "fulfilled") {
        setQuizQuestions(Array.isArray(quizRes.value) ? quizRes.value : []);
        anySuccess = true;
      }
      if (guessPhotoRes.status === "fulfilled") {
        setGuessPhotoRounds(Array.isArray(guessPhotoRes.value) ? guessPhotoRes.value : []);
        anySuccess = true;
      }
      if (scoresRes.status === "fulfilled") {
        setGameScores(Array.isArray(scoresRes.value) ? scoresRes.value : []);
        anySuccess = true;
      }
      if (timelineRes.status === "fulfilled") {
        setMongoTimeline(Array.isArray(timelineRes.value) ? timelineRes.value : []);
        anySuccess = true;
      }
      if (memoriesRes.status === "fulfilled") {
        setMongoMemories(Array.isArray(memoriesRes.value) ? memoriesRes.value : []);
        anySuccess = true;
      }

      if (anySuccess) {
        setServerOnline(true);
        setSyncError("");
      } else {
        const firstErr = results.find((r) => r.status === "rejected")?.reason;
        setServerOnline(false);
        setSyncError(firstErr?.message || "Could not reach MongoDB backend.");
      }
    } catch (e) {
      console.error("Could not load MongoDB data:", e);
      setServerOnline(false);
      setSyncError(e?.message || "Could not reach MongoDB backend.");
    } finally {
      if (isInitial) setGameDataLoading(false);
    }
  }, []);

  // ── Sync unsynced local-only memories & timeline events up to MongoDB ────────
  const syncLocalToCloud = useCallback(async () => {
    if (syncingRef.current || !hydrated || !serverOnline) return;

    const mongoMemIds = new Set(mongoMemories.map((m) => m.id || m._id));
    const pendingMemories = store.memories.filter(
      (m) => m && (m.id || m._id) && m.id !== "m1" && m.id !== "m2" && m.id !== "m3" && !mongoMemIds.has(m.id || m._id),
    );

    const mongoTlIds = new Set(mongoTimeline.map((t) => t.id || t._id));
    const mongoTlKeys = new Set(mongoTimeline.map((t) => `${t.date}::${(t.title || "").trim().toLowerCase()}`));
    const pendingTimeline = store.timeline.filter(
      (t) =>
        t &&
        typeof t.id === "string" &&
        t.id.startsWith("t_") &&
        !mongoTlIds.has(t.id) &&
        !mongoTlKeys.has(`${t.date}::${(t.title || "").trim().toLowerCase()}`),
    );

    if (pendingMemories.length === 0 && pendingTimeline.length === 0) return;

    syncingRef.current = true;
    setSyncingLocal(true);
    try {
      for (const localMem of pendingMemories) {
        const localId = localMem.id || localMem._id;
        try {
          const { payload, skipReason } = await prepareMemoryForCloud(localMem);
          if (skipReason || !payload) {
            setSyncError(skipReason || "Media cannot be synced.");
            continue;
          }
          const created = await memoriesApi.create(payload);
          if (created) {
            setMongoMemories((prev) => [
              created,
              ...prev.filter((m) => m.id !== created.id && m.id !== localId && m._id !== localId),
            ]);
            setStore((prev) => ({
              ...prev,
              memories: prev.memories.filter((m) => m.id !== localId && m._id !== localId),
            }));
          }
        } catch (err) {
          console.error("Failed syncing local memory:", err);
          setSyncError(err?.message || "Failed to sync local memory to MongoDB.");
        }
      }

      for (const localEvt of pendingTimeline) {
        try {
          const { id: _tempId, ...evtPayload } = localEvt;
          const created = await timelineApi.create(evtPayload);
          if (created) {
            setMongoTimeline((prev) =>
              [...prev.filter((t) => t.id !== created.id && t.id !== localEvt.id), created].sort((a, b) =>
                a.date.localeCompare(b.date),
              ),
            );
            setStore((prev) => ({
              ...prev,
              timeline: prev.timeline.filter((t) => t.id !== localEvt.id),
            }));
          }
        } catch (err) {
          console.error("Failed syncing local timeline event:", err);
        }
      }
    } finally {
      syncingRef.current = false;
      setSyncingLocal(false);
    }
  }, [hydrated, serverOnline, mongoMemories, mongoTimeline, store.memories, store.timeline]);

  useEffect(() => {
    if (hydrated && serverOnline && !gameDataLoading) {
      syncLocalToCloud();
    }
  }, [hydrated, serverOnline, gameDataLoading, syncLocalToCloud]);

  const refreshNow = useCallback(async () => {
    await refreshCloudData(false);
    await syncLocalToCloud();
  }, [refreshCloudData, syncLocalToCloud]);

  useEffect(() => {
    let active = true;
    refreshCloudData(true);

    // Auto-refresh from MongoDB Atlas every 12 seconds so all connected devices stay 100% in sync
    const timer = setInterval(() => {
      if (active) refreshCloudData(false);
    }, 12000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [refreshCloudData]);

  // ─── Actions ────────────────────────────────────────────────────────────────
  const addMemory = useCallback(async (memory) => {
    const tempId = "m_" + Date.now();
    const tempMem = { ...memory, id: tempId, _id: tempId };

    // Optimistically update both states so new memory shows instantly on frontend UI
    setMongoMemories((prev) => [tempMem, ...prev]);
    setStore((prev) => ({ ...prev, memories: [tempMem, ...prev.memories] }));

    try {
      const { payload, skipReason } = await prepareMemoryForCloud(memory);
      if (skipReason || !payload) {
        setMongoMemories((prev) => prev.filter((m) => m.id !== tempId && m._id !== tempId));
        setSyncError(skipReason || "Saved on this device only.");
        return { ok: true, cloud: false, memory: tempMem, error: skipReason };
      }

      const created = await memoriesApi.create(payload);
      if (created) {
        setMongoMemories((prev) => [
          created,
          ...prev.filter((m) => m.id !== tempId && m._id !== tempId && m.id !== created.id),
        ]);
        // Remove temp copy from local store once persisted in MongoDB
        setStore((prev) => ({
          ...prev,
          memories: prev.memories.filter((m) => m.id !== tempId && m._id !== tempId && m.id !== created.id),
        }));
        setServerOnline(true);
        setSyncError("");
        return { ok: true, cloud: true, memory: created };
      }
      return { ok: true, cloud: false, memory: tempMem };
    } catch (e) {
      console.error("addMemory MongoDB error:", e);
      setMongoMemories((prev) => prev.filter((m) => m.id !== tempId && m._id !== tempId));
      setSyncError(e?.message || "Saved locally only — could not reach MongoDB.");
      return { ok: true, cloud: false, memory: tempMem, error: e.message };
    }
  }, []);

  const deleteMemory = useCallback(async (memoryId) => {
    if (!memoryId) return;

    // Clean up any local IndexedDB blobs associated with this memory
    const target =
      mongoMemories.find((m) => m && (m.id === memoryId || m._id === memoryId)) ||
      store.memories.find((m) => m && (m.id === memoryId || m._id === memoryId));
    if (target) {
      for (const field of [target.image, target.video, target.thumbnail]) {
        if (isLocalBlobUrl(field)) {
          deleteBlobFromMediaDb(field.slice(LOCAL_BLOB_SCHEME.length));
        }
      }
    }

    setStore((prev) => ({
      ...prev,
      memories: prev.memories.filter((m) => m && m.id !== memoryId && m._id !== memoryId),
    }));
    setMongoMemories((prev) => prev.filter((m) => m && m.id !== memoryId && m._id !== memoryId));

    if (String(memoryId).startsWith("m_")) return;

    try {
      await memoriesApi.remove(memoryId);
    } catch (e) {
      console.error("deleteMemory MongoDB error:", e);
    }
  }, [mongoMemories, store.memories]);

  const addJoke = useCallback((joke) => {
    setStore((prev) => ({ ...prev, jokes: [{ ...joke, id: "j_" + Date.now() }, ...prev.jokes] }));
  }, []);

  const addTimelineEvent = useCallback(async (event) => {
    const tempId = "t_" + Date.now();
    const newEvt = { ...event, id: tempId };

    setStore((prev) => ({
      ...prev,
      timeline: [...prev.timeline, newEvt].sort((a, b) => a.date.localeCompare(b.date)),
    }));

    try {
      const created = await timelineApi.create(event);
      if (created) {
        setMongoTimeline((prev) =>
          [...prev.filter((t) => t.id !== tempId && t.id !== created.id), created].sort((a, b) =>
            a.date.localeCompare(b.date),
          ),
        );
        // Remove temp local item once saved to MongoDB so it doesn't duplicate
        setStore((prev) => ({
          ...prev,
          timeline: prev.timeline.filter((t) => t.id !== tempId),
        }));
        setServerOnline(true);
      }
    } catch (e) {
      console.error("addTimelineEvent MongoDB error:", e);
    }
  }, []);

  const toggleFuture = useCallback((id) => {
    setStore((prev) => ({
      ...prev,
      futureMemories: prev.futureMemories.map((f) => f.id === id ? { ...f, done: !f.done } : f),
    }));
  }, []);

  const markGameUnlocked = useCallback((gameId) => {
    setStore((prev) =>
      prev.unlockedGames.includes(gameId)
        ? prev
        : { ...prev, unlockedGames: [...prev.unlockedGames, gameId] },
    );
  }, []);

  // ─── Quiz CRUD → MongoDB ────────────────────────────────────────────────────
  const addQuizQuestion = useCallback(async (questionData) => {
    try {
      const created = await quizApi.create(questionData);
      setQuizQuestions((prev) => [...prev, created]);
      return created;
    } catch (e) {
      console.error("addQuizQuestion failed:", e);
      throw e;
    }
  }, []);

  const updateQuizQuestion = useCallback(async (questionId, updates) => {
    try {
      const updated = await quizApi.update(questionId, updates);
      setQuizQuestions((prev) => prev.map((q) => q.id === questionId ? updated : q));
    } catch (e) {
      console.error("updateQuizQuestion failed:", e);
      throw e;
    }
  }, []);

  const deleteQuizQuestion = useCallback(async (questionId) => {
    try {
      await quizApi.remove(questionId);
      setQuizQuestions((prev) => prev.filter((q) => q.id !== questionId));
    } catch (e) {
      console.error("deleteQuizQuestion failed:", e);
      throw e;
    }
  }, []);

  // ─── Guess Photo CRUD → MongoDB ─────────────────────────────────────────────
  const addGuessPhotoRound = useCallback(async (roundData) => {
    try {
      const created = await guessPhotoApi.create(roundData);
      setGuessPhotoRounds((prev) => [...prev, created]);
      return created;
    } catch (e) {
      console.error("addGuessPhotoRound failed:", e);
      throw e;
    }
  }, []);

  const updateGuessPhotoRound = useCallback(async (roundId, updates) => {
    try {
      const updated = await guessPhotoApi.update(roundId, updates);
      setGuessPhotoRounds((prev) => prev.map((r) => r.id === roundId ? updated : r));
    } catch (e) {
      console.error("updateGuessPhotoRound failed:", e);
      throw e;
    }
  }, []);

  const deleteGuessPhotoRound = useCallback(async (roundId) => {
    try {
      await guessPhotoApi.remove(roundId);
      setGuessPhotoRounds((prev) => prev.filter((r) => r.id !== roundId));
    } catch (e) {
      console.error("deleteGuessPhotoRound failed:", e);
      throw e;
    }
  }, []);

  const saveGameScore = useCallback(async (scoreData) => {
    try {
      const created = await scoresApi.create(scoreData);
      setGameScores((prev) => [created, ...prev]);
      return created;
    } catch (e) {
      console.error("saveGameScore failed:", e);
    }
  }, []);

  const resetStore = useCallback(() => {
    localStorage.removeItem(STORE_KEY);
    clearDbStore().catch((e) => console.error("Could not clear saved story data", e));
    setStore(getDefaultStore());
  }, []);

  const effectiveTimeline = useMemo(() => {
    if (mongoTimeline.length === 0) return store.timeline;
    const mongoIds = new Set(mongoTimeline.map((t) => t.id || t._id));
    const mongoKeys = new Set(mongoTimeline.map((t) => `${t.date}::${(t.title || "").trim().toLowerCase()}`));
    // Only include unsynced custom local events (t_...), never re-merge local seed TIMELINE items
    const localOnly = store.timeline.filter(
      (t) =>
        t &&
        typeof t.id === "string" &&
        t.id.startsWith("t_") &&
        !mongoIds.has(t.id) &&
        !mongoKeys.has(`${t.date}::${(t.title || "").trim().toLowerCase()}`),
    );
    return [...mongoTimeline, ...localOnly].sort((a, b) => a.date.localeCompare(b.date));
  }, [mongoTimeline, store.timeline]);

  const effectiveMemories = useMemo(() => {
    const realMongo = mongoMemories.filter((m) => m && m.id !== "m1" && m.id !== "m2" && m.id !== "m3");
    const mongoIds = new Set(realMongo.map((m) => m.id || m._id));
    const localOnly = store.memories.filter(
      (m) => m && (m.id || m._id) && m.id !== "m1" && m.id !== "m2" && m.id !== "m3" && !mongoIds.has(m.id || m._id),
    );
    return [...realMongo, ...localOnly];
  }, [mongoMemories, store.memories]);

  const unsyncedCount = useMemo(() => {
    const mongoIds = new Set(mongoMemories.map((m) => m.id || m._id));
    return store.memories.filter(
      (m) => m && (m.id || m._id) && m.id !== "m1" && m.id !== "m2" && m.id !== "m3" && !mongoIds.has(m.id || m._id),
    ).length;
  }, [mongoMemories, store.memories]);

  return (
    <DataContext.Provider
      value={{
        ...store,
        timeline: effectiveTimeline,
        memories: effectiveMemories,
        mongoMemories,
        // MongoDB-backed game data, timeline & scores
        quizQuestions,
        guessPhotoRounds,
        gameScores,
        mongoTimeline,
        serverOnline,
        syncError,
        syncingLocal,
        unsyncedCount,
        gameDataLoading,
        refreshNow,
        syncLocalToCloud,
        saveGameScore,
        // Actions
        addMemory,
        deleteMemory,
        addJoke,
        addTimelineEvent,
        toggleFuture,
        markGameUnlocked,
        addQuizQuestion,
        updateQuizQuestion,
        deleteQuizQuestion,
        addGuessPhotoRound,
        updateGuessPhotoRound,
        deleteGuessPhotoRound,
        resetStore,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside DataProvider");
  return ctx;
}
