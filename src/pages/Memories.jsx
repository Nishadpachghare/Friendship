import React, { useState, useMemo, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Plus, Trash2, Database, WifiOff } from "lucide-react";
import { useData } from "../context/DataContext.jsx";
import { MEMORY_CATEGORIES } from "../data/seedData.js";
import MemoryCard from "../components/MemoryCard.jsx";
import AddMemoryModal from "../components/AddMemoryModal.jsx";
import GoldDivider from "../components/GoldDivider.jsx";
import { getOptimizedCloudinaryUrl, isLocalBlobUrl, resolveLocalBlobUrl } from "../utils/cloudinary.js";

export default function Memories() {
  const { memories, addMemory, deleteMemory, serverOnline } = useData();
  const [filter, setFilter] = useState("All");
  const [open, setOpen] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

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
        if (!cancelled) setOpenMediaSrc(raw);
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
            {serverOnline ? (
              <span className="text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-full font-sans tracking-wide flex items-center gap-1 font-normal">
                <Database size={10} /> MongoDB
              </span>
            ) : (
              <span className="text-[10px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-full font-sans tracking-wide flex items-center gap-1 font-normal">
                <WifiOff size={10} /> Local Mode
              </span>
            )}
          </h1>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-2 text-sm text-ink bg-gold hover:bg-gold-light rounded-full px-5 py-2.5 self-start transition-colors"
        >
          <Plus size={16} /> Add memory
        </button>
      </div>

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

      {filtered.length === 0 ? (
        <p className="text-ash text-sm italic py-16 text-center">
          Nothing here yet -- add the first one.
        </p>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((m) => (
            <MemoryCard key={m.id || m._id} memory={m} onOpen={setOpen} />
          ))}
        </div>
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
