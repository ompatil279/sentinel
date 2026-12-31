"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Navigation, Card } from "@sentinel/ui";
import { KeyRound, Building2 } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import "./account.css";

const Account = z.object({
  active: z.string(),
  organizations: z.array(
    z.object({ id: z.string(), name: z.string(), role: z.string() }),
  ),
  permissions: z.array(z.string()),
});
type Account = z.infer<typeof Account>;
async function read() {
  const result = await fetch("/api/auth/me", {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (result.status === 401) return null;
  if (!result.ok) throw Error();
  return Account.parse(await result.json());
}
async function write(action: string, body: object) {
  const challenge = await fetch("/api/auth/challenge", {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const { csrf } = await challenge.json();
  return fetch("/api/auth/" + action, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
}
export default function AccountPage() {
  const [account, set] = useState<Account | null>(null);
  const [busy, wait] = useState(true);
  const [joining, join] = useState(false);
  const [provider, enable] = useState(false);
  const [error, warn] = useState("");
  const [token, display] = useState("");
  useEffect(() => {
    let live = true;
    fetch("/api/auth/provider", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (live) enable(data.enabled === true);
      })
      .catch(() => {});
    read()
      .then((value) => {
        if (live) set(value);
      })
      .catch(() => {
        if (live) warn("Account service unavailable.");
      })
      .finally(() => {
        if (live) wait(false);
      });
    function revalidate() {
      location.reload();
    }
    const channel = new BroadcastChannel("sentinel-session");
    channel.onmessage = revalidate;
    function restore(e: PageTransitionEvent) {
      if (e.persisted) revalidate();
    }
    window.addEventListener("pageshow", restore);
    return () => {
      live = false;
      channel.close();
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  async function act(action: string, body: object = {}) {
    if (busy) return;
    wait(true);
    warn("");
    display("");
    try {
      const response = await write(action, body);
      if (!response.ok) {
        const detail = (await response.json()).detail;
        if (response.status === 401) set(null);
        warn(
          typeof detail === "string" ? detail : "Unable to complete request.",
        );
        return;
      }
      if (action === "invite") {
        display((await response.json()).token);
        return;
      }
      set(null);
      join(false);
      const channel = new BroadcastChannel("sentinel-session");
      channel.postMessage("refresh");
      channel.close();
      set(await read());
    } catch {
      set(null);
      warn("Unable to confirm session. Reload to retry.");
    } finally {
      wait(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    event.currentTarget.reset();
    void act(account ? "invite" : joining ? "accept" : "login", data);
  }
  const active = account?.organizations.find((o) => o.id === account.active);
  return (
    <>
      <Navigation>
        <Link href="/health">System health</Link>
      </Navigation>
      <main className="wrap account">
        <Card>
          {busy ? (
            <div role="status">Checking session…</div>
          ) : account && active ? (
            <>
              <Building2 />
              <h1>{active.name}</h1>
              <Link className="underline block mb-3" href="/dashboard">
                Command Centre
              </Link>
              <div>Current role · {active.role}</div>
              {account.permissions.includes("audit") && (
                <Link href="/governance">Internal compliance →</Link>
              )}
              <label>
                Organization
                <select
                  value={active.id}
                  onChange={(e) =>
                    act("switch", { organization: e.target.value })
                  }
                >
                  {account.organizations.map((o) => (
                    <option value={o.id} key={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              {account.permissions.includes("invite") && (
                <form onSubmit={submit}>
                  <h2>Invite a teammate</h2>
                  <label>
                    Email
                    <input
                      name="email"
                      type="email"
                      autoComplete="off"
                      required
                    />
                  </label>
                  <label>
                    Role
                    <select name="role">
                      {[
                        "Viewer",
                        "Auditor",
                        "Analyst",
                        ...(active.role === "Owner" ? ["Admin"] : []),
                      ].map((role) => (
                        <option key={role}>{role}</option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit">Create invitation</Button>
                  {token && (
                    <label>
                      Private invitation code · expires in 24 hours
                      <input
                        readOnly
                        value={token}
                        onFocus={(e) => e.target.select()}
                      />
                    </label>
                  )}
                </form>
              )}
              <Button variant="outline" onClick={() => act("logout")}>
                Sign out
              </Button>
            </>
          ) : (
            <>
              <KeyRound />
              <h1>{joining ? "Join organization" : "Sign in"}</h1>
              {provider && !joining && (
                <a className="block underline my-4" href="/api/auth/oidc">
                  Sign in with your organization
                </a>
              )}
              <div>
                {joining
                  ? "Use the code from your organization owner."
                  : "Access your Sentinel AI workspace."}
              </div>
              <form onSubmit={submit}>
                <label>
                  Email
                  <input
                    type="email"
                    name="email"
                    required
                    autoComplete="username"
                  />
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    required
                    minLength={12}
                    maxLength={256}
                    autoComplete={joining ? "new-password" : "current-password"}
                  />
                </label>
                {joining && (
                  <>
                    <small>
                      Use your existing password or create one with 12 or more
                      characters.
                    </small>
                    <label>
                      Invitation code
                      <input name="token" required autoComplete="off" />
                    </label>
                  </>
                )}
                <Button type="submit">
                  {joining ? "Accept invitation" : "Continue"}
                </Button>
              </form>
              <Button
                variant="outline"
                onClick={() => {
                  join(!joining);
                  warn("");
                }}
              >
                {joining ? "Back to sign in" : "Use an invitation"}
              </Button>
            </>
          )}
          {error && (
            <div role="alert" className="warn mt-4">
              {error}
            </div>
          )}
        </Card>
      </main>
    </>
  );
}
