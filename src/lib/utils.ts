import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(bytes: number, decimals = 2) {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export function safeFilename(name: string): string {
  let n = name.trim();
  if (!n) return "";
  if (n.toLowerCase().endsWith(".pdf")) n = n.slice(0, -4);
  for (const ch of '<>:"/\\|?*') {
    n = n.replaceAll(ch, "_");
  }
  return n.trim().replace(/^\.+|\.+$/g, "") || "";
}
