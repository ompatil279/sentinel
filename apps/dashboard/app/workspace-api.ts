"use client";
import { useEffect } from "react";

export function useSessionRefresh() {
  useEffect(() => {
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = () => location.reload();
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("pageshow", restore);
    return () => {
      channel.close();
      window.removeEventListener("pageshow", restore);
    };
  }, []);
}
export async function workspace<T>(path: string, body?: object): Promise<T> {
  const init: RequestInit = {
    cache: "no-store",
    signal: AbortSignal.timeout(16000),
  };
  if (body) {
    const challenge = await fetch("/api/auth/challenge", init);
    init.method = "POST";
    init.headers = {
      "Content-Type": "application/json",
      "X-CSRF-Token": (await challenge.json()).csrf,
    };
    init.body = JSON.stringify(body);
  }
  const res = await fetch("/api/dashboard/" + path, init);
  if (res.status === 401 && path === "lab")
    throw Error("Lab session ended. Open a new lab.");
  if (res.status === 429) throw Error("Quota reached. Try again later.");
  if (res.status === 401) location.replace("/account");
  if (!res.ok)
    throw Error(
      res.status === 403
        ? "Access denied for this role."
        : res.status === 409
          ? "Conflicting records or workspace changed."
          : res.status === 422
            ? "Check required fields, references and timestamps."
            : "Service unavailable. Please retry.",
    );
  return res.json();
}
