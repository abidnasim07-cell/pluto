import { createFileRoute } from "@tanstack/react-router";

// "Share to Pluto" from another app (Zomato, Blinkit, Drive, Gallery ...). Android sends the shared
// file here as a form POST. The server keeps nothing: it answers with a tiny page that puts the
// file into the phone's own storage (the same place a receipt waits in while an expense is being
// added) and opens the New expense screen, which picks it up, uploads it and lets the person fill
// in the rest. Sign-in happens as usual on that screen.
const MAX_BYTES = 9 * 1024 * 1024;
const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

function mimeOf(file: File): string {
  if (file.type && file.type !== "application/octet-stream") return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXTENSION[ext] ?? file.type;
}

function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** JSON that is safe to place inside a <script> tag. */
const safeJson = (v: unknown) =>
  JSON.stringify(v)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

const PAGE_JS = `(function(){
var d=JSON.parse(document.getElementById("d").textContent);
function go(){location.replace("/app/new?source=share")}
try{if(d.note){localStorage.setItem("pluto.addDraft",JSON.stringify({note:d.note,savedAt:Date.now()}))}}catch(e){}
if(!d.b64){go();return}
try{
var bin=atob(d.b64),u=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
var blob=new Blob([u],{type:d.type});
var req=indexedDB.open("pluto",1);
req.onupgradeneeded=function(){if(!req.result.objectStoreNames.contains("kv"))req.result.createObjectStore("kv")};
req.onerror=go;
req.onsuccess=function(){var db=req.result;var tx=db.transaction("kv","readwrite");
tx.objectStore("kv").put({blob:blob,name:d.name,type:d.type,savedAt:Date.now(),shared:true},"pending-receipt");
tx.oncomplete=function(){db.close();go()};tx.onerror=function(){db.close();go()};tx.onabort=go}
}catch(e){go()}
})();`;

function page(data: { b64: string; name: string; type: string; note: string }) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Opening Pluto…</title></head>
<body style="margin:0;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#FDB813;font:600 16px system-ui,sans-serif;color:#111">
Opening Pluto…
<script type="application/json" id="d">${safeJson(data)}</script>
<script>${PAGE_JS}</script></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export const Route = createFileRoute("/share-target")({
  server: {
    handlers: {
      // Opened directly (not shared to): just go to the New expense screen.
      GET: () => new Response(null, { status: 303, headers: { location: "/app/new" } }),
      POST: async ({ request }) => {
        let form: FormData;
        try {
          form = await request.formData();
        } catch {
          return page({ b64: "", name: "", type: "", note: "" });
        }
        const text = (k: string) => {
          const v = form.get(k);
          return typeof v === "string" ? v.trim() : "";
        };
        const note = [...new Set([text("title"), text("text"), text("url")].filter(Boolean))]
          .join(" ")
          .slice(0, 300);
        const file = [...form.values()].find(
          (v): v is File => typeof v !== "string" && v.size > 0 && v.size <= MAX_BYTES,
        );
        if (!file) return page({ b64: "", name: "", type: "", note });
        const bytes = new Uint8Array(await file.arrayBuffer());
        return page({
          b64: toBase64(bytes),
          name: file.name || "shared-receipt",
          type: mimeOf(file),
          note,
        });
      },
    },
  },
});
