import React, { useMemo, useEffect, useState } from "react";
import { Play, Cloud } from "lucide-react";
import { motion } from "framer-motion";
import {
  getCloudinaryVideoThumbnail,
  getOptimizedCloudinaryUrl,
  isLocalBlobUrl,
  resolveLocalBlobUrl,
} from "../utils/cloudinary.js";
import { resolveApiMediaUrl } from "../utils/api.js";

export default function MemoryCard({ memory, onOpen }) {
  const [blobImage, setBlobImage] = useState("");
  const [blobVideo, setBlobVideo] = useState("");
  const [imgLoaded, setImgLoaded] = useState(false);

  const syncImage = useMemo(() => {
    if (!memory.image || isLocalBlobUrl(memory.image)) return "";
    return memory.image.includes("cloudinary.com")
      ? getOptimizedCloudinaryUrl(memory.image, { width: 600, quality: "auto" })
      : resolveApiMediaUrl(memory.image);
  }, [memory.image]);

  const syncVideo = useMemo(() => {
    if (!memory.video || isLocalBlobUrl(memory.video)) return "";
    return resolveApiMediaUrl(memory.video);
  }, [memory.video]);

  // Only resolve asynchronously when using localblob:// IndexedDB entries
  useEffect(() => {
    const needImgBlob = isLocalBlobUrl(memory.image);
    const needVidBlob = isLocalBlobUrl(memory.video);
    if (!needImgBlob && !needVidBlob) {
      setBlobImage("");
      setBlobVideo("");
      return;
    }

    let cancelled = false;
    const objUrls = [];

    async function resolve() {
      if (needImgBlob) {
        const url = await resolveLocalBlobUrl(memory.image);
        if (!cancelled) { setBlobImage(url); if (url) objUrls.push(url); }
      }
      if (needVidBlob) {
        const url = await resolveLocalBlobUrl(memory.video);
        if (!cancelled) { setBlobVideo(url); if (url) objUrls.push(url); }
      }
    }

    resolve();
    return () => {
      cancelled = true;
      objUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [memory.image, memory.video]);

  const resolvedImage = syncImage || blobImage;
  const resolvedVideo = syncVideo || blobVideo;

  const thumbnailSrc = useMemo(() => {
    if (memory.thumbnail && !isLocalBlobUrl(memory.thumbnail)) {
      return memory.thumbnail.includes("cloudinary.com")
        ? getOptimizedCloudinaryUrl(memory.thumbnail, { width: 600, quality: "auto" })
        : resolveApiMediaUrl(memory.thumbnail);
    }
    if (resolvedVideo && resolvedVideo.includes("cloudinary.com"))
      return getCloudinaryVideoThumbnail(resolvedVideo);
    return "";
  }, [memory.thumbnail, resolvedVideo]);

  const isVideo = memory.mediaType === "video" || (!!memory.video && !memory.image);
  const cardPhotoSrc = !isVideo ? (thumbnailSrc || resolvedImage) : "";
  const isCloudinary =
    (memory.image && memory.image.includes("cloudinary.com")) ||
    (memory.video && memory.video.includes("cloudinary.com"));
  const isLocal =
    isLocalBlobUrl(memory.image || "") || isLocalBlobUrl(memory.video || "");
  const isDeviceOnly = String(memory.id || "").startsWith("m_");

  useEffect(() => {
    setImgLoaded(false);
  }, [cardPhotoSrc, thumbnailSrc]);

  return (
    <motion.button
      type="button"
      onClick={() => onOpen(memory)}
      whileHover={{ y: -4 }}
      className="glass rounded-xl overflow-hidden text-left group w-full h-full flex flex-col"
    >
      <div className="aspect-[4/3] w-full bg-ink2 flex items-center justify-center overflow-hidden relative shrink-0">
        {isVideo && thumbnailSrc ? (
          <>
            {!imgLoaded && <div className="absolute inset-0 bg-gold/5 animate-pulse" />}
            <img
              src={thumbnailSrc}
              alt={memory.caption}
              decoding="async"
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgLoaded(true)}
              className={`w-full h-full object-cover group-hover:scale-105 transition-all duration-500 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity">
              <span className="bg-black/60 rounded-full p-3 shadow-goldglow">
                <Play size={22} className="text-gold fill-gold" />
              </span>
            </span>
          </>
        ) : isVideo && resolvedVideo ? (
          <>
            <video
              src={`${resolvedVideo}#t=0.5`}
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="bg-black/50 rounded-full p-3 shadow-goldglow">
                <Play size={22} className="text-gold fill-gold" />
              </span>
            </span>
          </>
        ) : cardPhotoSrc ? (
          <>
            {!imgLoaded && <div className="absolute inset-0 bg-gold/5 animate-pulse" />}
            <img
              src={cardPhotoSrc}
              alt={memory.caption}
              decoding="async"
              loading="lazy"
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgLoaded(true)}
              className={`w-full h-full object-cover group-hover:scale-105 transition-all duration-500 ${imgLoaded ? "opacity-100" : "opacity-0"}`}
            />
          </>
        ) : (
          <span className="text-ash text-xs tracking-widest">NO PHOTO YET</span>
        )}

        {/* Storage / Sync badge */}
        {(isDeviceOnly || isCloudinary || isLocal) && (
          <span className="absolute top-2 right-2 bg-black/65 backdrop-blur-sm rounded-full px-2 py-0.5 flex items-center gap-1 opacity-75 group-hover:opacity-100 transition-opacity">
            <Cloud size={9} className={isDeviceOnly || isLocal ? "text-amber-400" : "text-gold"} />
            <span className={`text-[8px] tracking-widest ${isDeviceOnly || isLocal ? "text-amber-400" : "text-gold"}`}>
              {isDeviceOnly ? "DEVICE ONLY" : isCloudinary ? "CDN" : "LOCAL"}
            </span>
          </span>
        )}
      </div>

      <div className="p-4">
        <p className="text-xs text-gold tracking-widest mb-1">
          {memory.category?.toUpperCase()}
        </p>
        <p className="text-parchment/90 text-sm line-clamp-2">{memory.caption}</p>
        <p className="text-ash text-xs mt-2">{memory.date}</p>
      </div>
    </motion.button>
  );
}
