import { compressImage } from "@/lib/mobile";

/** iPhones and some Android phones save photos as HEIC/HEIF, which most browsers cannot show. */
export function isHeic(file: { name: string; type: string }): boolean {
  return /^image\/hei[cf]$/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

async function heicToJpeg(file: File): Promise<File> {
  // loaded only when a HEIC photo is chosen: it is a big library
  const { default: heic2any } = await import("heic2any");
  const out = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.85 });
  const blob = Array.isArray(out) ? out[0] : out;
  if (!blob) throw new Error("empty");
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
}

/**
 * Gets a chosen photo ready to upload: HEIC becomes JPEG, big photos are shrunk, PDFs pass through.
 * Throws an error with a message fit to show the person.
 */
export async function prepareReceipt(file: File): Promise<File> {
  let f = file;
  if (isHeic(f)) {
    try {
      f = await heicToJpeg(f);
    } catch {
      throw new Error("Could not read this HEIC photo. Take a new photo or choose a JPG.");
    }
  }
  return compressImage(f);
}
