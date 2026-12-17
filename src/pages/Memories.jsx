import React, { useState, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Plus, Trash2, Database, WifiOff, RefreshCw, AlertTriangle } from "lucide-react";
import { useData } from "../context/DataContext.jsx";
import { MEMORY_CATEGORIES } from "../data/seedData.js";
import MemoryCard from "../components/MemoryCard.jsx";
import AddMemoryModal from "../components/AddMemoryModal.jsx";
import GoldDivider from "../components/GoldDivider.jsx";
import { getOptimizedCloudinaryUrl, isLocalBlobUrl, resolveLocalBlobUrl } from "../utils/cloudinary.js";
import { resolveApiMediaUrl } from "../utils/api.js";

export default function Memories() {
  const {
    memories,
    addMemory,
    deleteMemory,
    serverOnline,
    syncError,
    syncingLocal,
    unsyncedCount,
    gameDataLoading,
    refreshNow,
  } = useData();
  const [filter, setFilter] = useState("All");
  const [open, setOpen] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(12);
  const loadMoreRef = useRef(null);

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshNow();
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    setConfirmDelete(false);
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const filtered = useMemo(
    () =>
      filter === "All"
        ? memories
        : memories.filter((m) => m.category === filter),
    [memories, filter],
  );

  useEffect(() => {
    setVisibleCount(12);
  }, [filter]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filtered.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + 12, filtered.length));
        }
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filtered.length]);

  const visibleMemories = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount],
  );

  const [openMediaSrc, setOpenMediaSrc] = useState("");

  // Resolve media URL — handles Cloudinary, data URLs, and localblob:// scheme
  useEffect(() => {
    if (!open) { setOpenMediaSrc(""); return; }
    let cancelled = false;
    let objUrl = "";

    async function resolve() {
      const raw = open.video || open.image || "";
      if (!raw) { if (!cancelled) setOpenMediaSrc(""); return; }

      if (isLocalBlobUrl(raw)) {
        objUrl = await resolveLocalBlobUrl(raw);
        if (!cancelled) setOpenMediaSrc(objUrl);
      } else if (raw.includes("cloudinary.com") && !open.video) {
        if (!cancelled) setOpenMediaSrc(getOptimizedCloudinaryUrl(raw, { quality: "auto" }));
      } else {
        if (!cancelled) setOpenMediaSrc(resolveApiMediaUrl(raw));
      }
    }

    resolve();
    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [open]);

  const isOpenVideo =
    !!open && (open.mediaType === "video" || (!!open.video && !open.image));

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-16">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8">
        <div>
          <p className="text-xs tracking-[0.4em] text-ash mb-2">
            THE SCRAPBOOK
          </p>
          <h1 className="font-display text-4xl sm:text-5xl gold-text-anim flex flex-wrap items-center gap-3">
            <span>Memory Gallery</span>
            {syncingLocal ? (
              <span className="text-[10px] text-gold bg-gold/10 border border-gold/25 px-2.5 py-1 rounded-full font-sans tracking-wide flex items-center gap-1 font-normal">
                <RefreshCw size={10} className="animate-spin" /> Syncing...
              </span>
            ) : serverOnline && unsyncedCount === 0 ? (
              <span className="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full font-sans tracking-wide flex items-center gap-1 font-normal">
                <Database size={10} /> MongoDB Synced
              </span>
            ) : serverOnline && unsyncedCount > 0 ? (
              <span className="text-[10px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-full font-sans tracking-wide flex items-center gap-1 font-normal">
                <AlertTriangle size={10} /> {unsyncedCount} Device Only
              </span>
            ) : (
              <span className="text-[10px] text-red-400 bg-red-500/10 border border-red-500/20 px-2.5 py-1 rounded-full font-sans tracking-wide flex items-center gap-1 font-normal">
                <WifiOff size={10} /> Cloud Offline
              </span>
            )}
          </h1>
        </div>
        <div className="flex items-center gap-2.5 self-start">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing || syncingLocal}
            title="Sync & refresh memories"
            aria-label="Sync and refresh memories"
            className="flex items-center gap-1.5 text-xs text-gold border border-gold/25 hover:border-gold/60 rounded-full px-3.5 py-2.5 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={14} className={refreshing || syncingLocal ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Sync</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="flex items-center gap-2 text-sm text-ink bg-gold hover:bg-gold-light rounded-full px-5 py-2.5 transition-colors"
          >
            <Plus size={16} /> Add memory
          </button>
        </div>
      </div>

      {(!serverOnline || unsyncedCount > 0 || syncError) && (
        <div className="mb-6 rounded-xl px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/25 text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="text-amber-400 shrink-0 mt-0.5" />
            <span>
              {!serverOnline
                ? `Cloud database (MongoDB) is currently unreachable${syncError ? `: ${syncError}` : "."} Any memories added right now are saved on this device only and won't show on mobile until MongoDB is connected.`
                : unsyncedCount > 0
                  ? `${unsyncedCount} ${unsyncedCount === 1 ? "memory is" : "memories are"} saved on this device only. Click Sync to upload to MongoDB so mobile can see them.`
                  : syncError}
            </span>
          </div>
          {serverOnline && unsyncedCount > 0 && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing || syncingLocal}
              className="shrink-0 bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 rounded-full px-3 py-1 font-medium transition-colors"
            >
              {syncingLocal ? "Syncing..." : "Sync to Cloud"}
            </button>
          )}
        </div>
      )}

      <GoldDivider />

      <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar sm:flex-wrap mb-8">
        {["All", ...MEMORY_CATEGORIES].map((c) => (
          <button
            key={c}
            onClick={() => setFilter(c)}
            className={`text-xs tracking-wide rounded-full px-4 py-2 border transition-colors shrink-0 ${
              filter === c
                ? "bg-gold text-ink border-gold"
                : "border-gold/25 text-parchment/70 hover:border-gold/60"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {gameDataLoading && filtered.length === 0 ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="glass rounded-xl overflow-hidden animate-pulse">
              <div className="aspect-[4/3] w-full bg-gold/10" />
              <div className="p-4 space-y-2.5">
                <div className="h-3 w-24 rounded bg-gold/15" />
                <div className="h-4 w-3/4 rounded bg-parchment/10" />
                <div className="h-3 w-20 rounded bg-parchment/10" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-ash text-sm italic py-16 text-center">
          Nothing here yet -- add the first one.
        </p>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleMemories.map((m) => (
              <MemoryCard key={m.id || m._id} memory={m} onOpen={setOpen} />
            ))}
          </div>
          {visibleCount < filtered.length && (
            <div ref={loadMoreRef} className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => Math.min(prev + 12, filtered.length))}
                className="text-xs tracking-widest uppercase text-gold border border-gold/30 hover:border-gold/60 rounded-full px-6 py-2.5 transition-colors"
              >
                Load more ({filtered.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center px-4"
            onClick={() => setOpen(null)}
          >
            <button
              type="button"
              onClick={() => setOpen(null)}
              aria-label="Close memory preview"
              className="absolute top-6 right-6 text-parchment hover:text-gold"
            >
              <X size={26} />
            </button>
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-2xl w-full text-center"
            >
              <div className="glass rounded-2xl overflow-hidden mb-6">
                {isOpenVideo && openMediaSrc ? (
                  <video
                    src={openMediaSrc}
                    controls
                    className="w-full max-h-[60vh] object-contain bg-black"
                  />
                ) : openMediaSrc ? (
                  <img
                    src={openMediaSrc}
                    alt={open.caption}
                    className="w-full max-h-[60vh] object-contain bg-black"
                  />
                ) : (
                  <div className="h-64 flex items-center justify-center text-ash text-sm tracking-widest">
                    NO PHOTO
                  </div>
                )}
              </div>
              <p className="font-display italic text-xl sm:text-2xl text-parchment/90">
                "{open.caption}"
              </p>
              <p className="text-gold text-sm tracking-widest mt-3">
                {open.date}
              </p>
              {open.addedBy && (
                <p className="text-ash text-xs mt-1">added by {open.addedBy}</p>
              )}
              {confirmDelete ? (
                <div className="mt-5 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      deleteMemory(open.id || open._id);
                      setOpen(null);
                    }}
                    className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-500 text-white text-sm rounded-full px-4 py-2 transition-colors"
                  >
                    <Trash2 size={14} /> Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="text-sm text-parchment/70 hover:text-gold border border-gold/25 rounded-full px-4 py-2 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="mt-5 inline-flex items-center gap-2 bg-red-500/85 hover:bg-red-500 text-white text-sm rounded-full px-4 py-2 transition-colors"
                >
                  <Trash2 size={14} /> Delete this memory
                </button>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAdd && (
          <AddMemoryModal onClose={() => setShowAdd(false)} onSave={addMemory} />
        )}
      </AnimatePresence>
    </div>
  );
}
