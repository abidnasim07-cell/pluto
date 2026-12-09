import { Check, Image as ImageIcon, RotateCcw, X, Zap, ZapOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { haptic } from "@/lib/mobile";
import { cn } from "@/lib/utils";

/** Long edge of a captured receipt: sharp enough to read, small enough to upload in a second. */
const MAX_EDGE = 2000;

/** True where the in-app camera can work (secure page, camera API present). */
export function canUseInAppCamera(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

type Phase = "starting" | "live" | "review" | "failed";

/**
 * Full-screen receipt camera inside the app. Opening the phone's camera app hands control to another
 * app, and Android often kills the browser behind it to free memory: the photo is then lost and the
 * app restarts. Taking the photo here keeps everything in one page and makes a small JPEG directly,
 * without ever holding a full 12 to 48 megapixel photo in memory.
 *
 * If the camera cannot start (no permission, no camera), `onFailed` falls back to the phone's own
 * camera; `onGallery` picks a saved photo or PDF instead.
 */
export function ReceiptCamera({
  onClose,
  onCapture,
  onFailed,
  onGallery,
}: {
  onClose: () => void;
  onCapture: (file: File) => void;
  onFailed: (why: string | null) => void;
  onGallery: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null); // null: the camera has no torch
  const [flash, setFlash] = useState(false);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const start = useCallback(async () => {
    setPhase("starting");
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      stream.current = s;
      const track = s.getVideoTracks()[0];
      const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorch(caps.torch ? false : null);
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
      }
      setPhase("live");
    } catch (e) {
      stop();
      const name = e instanceof DOMException ? e.name : "";
      setPhase("failed");
      onFailed(
        name === "NotAllowedError"
          ? "Camera permission is off, so the phone's camera will open instead."
          : null,
      );
    }
  }, [onFailed, stop]);

  useEffect(() => {
    void start();
    // the camera must stop when this screen closes, also when the app goes to the background
    const onHide = () => {
      if (document.visibilityState === "hidden") stop();
      else if (!stream.current && phase !== "review") void start();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (shot) URL.revokeObjectURL(shot.url);
    },
    [shot],
  );

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }

  async function capture() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    haptic(15);
    setFlash(true);
    setTimeout(() => setFlash(false), 160);
    const scale = Math.min(1, MAX_EDGE / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    try {
      canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
      if (!blob) return;
      const file = new File([blob], `receipt-${Date.now()}.jpg`, { type: "image/jpeg" });
      setShot({ file, url: URL.createObjectURL(file) });
      setPhase("review");
      stop(); // the camera is not needed while the photo is checked
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center justify-between px-3 pb-2 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
        <button
          type="button"
          aria-label="Close camera"
          onClick={onClose}
          className="grid size-11 place-items-center rounded-full bg-white/10 active:bg-white/20"
        >
          <X className="size-6" />
        </button>
        <span className="text-[15px] font-semibold">
          {phase === "review" ? "Is the receipt readable?" : "Snap receipt"}
        </span>
        {phase === "live" && torch !== null ? (
          <button
            type="button"
            aria-label={torch ? "Turn flash off" : "Turn flash on"}
            onClick={() => void toggleTorch()}
            className="grid size-11 place-items-center rounded-full bg-white/10 active:bg-white/20"
          >
            {torch ? <Zap className="size-5 text-[#FDB813]" /> : <ZapOff className="size-5" />}
          </button>
        ) : (
          <span className="size-11" />
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <video
          ref={video}
          playsInline
          muted
          autoPlay
          className={cn(
            "absolute inset-0 size-full object-cover",
            phase === "review" && "invisible",
          )}
        />
        {phase === "live" && (
          // corner guides help frame the whole receipt
          <div className="pointer-events-none absolute inset-x-8 inset-y-10 rounded-3xl border-2 border-white/60 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]" />
        )}
        {phase === "starting" && (
          <div className="absolute inset-0 grid place-items-center text-[14px] text-white/80">
            Starting camera…
          </div>
        )}
        {shot && phase === "review" && (
          <img
            src={shot.url}
            alt="Captured receipt"
            className="absolute inset-0 size-full object-contain"
          />
        )}
        {flash && <div className="absolute inset-0 bg-white/80" />}
      </div>

      <div className="flex items-center justify-around px-6 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-5">
        {phase === "review" && shot ? (
          <>
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(shot.url);
                setShot(null);
                void start();
              }}
              className="flex h-14 items-center gap-2 rounded-full bg-white/10 px-6 text-[16px] font-semibold active:bg-white/20"
            >
              <RotateCcw className="size-5" /> Retake
            </button>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                onCapture(shot.file);
              }}
              className="flex h-14 items-center gap-2 rounded-full bg-[#FDB813] px-7 text-[16px] font-bold text-neutral-950 active:scale-[0.97]"
            >
              <Check className="size-5" strokeWidth={3} /> Use photo
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              aria-label="Choose from gallery or files"
              onClick={onGallery}
              className="grid size-12 place-items-center rounded-full bg-white/10 active:bg-white/20"
            >
              <ImageIcon className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Take photo"
              disabled={phase !== "live"}
              onClick={() => void capture()}
              className="grid size-[76px] place-items-center rounded-full border-4 border-white/90 transition active:scale-95 disabled:opacity-40"
            >
              <span className="size-[60px] rounded-full bg-white" />
            </button>
            <span className="size-12" />
          </>
        )}
      </div>
    </div>
  );
}
