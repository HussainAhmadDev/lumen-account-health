import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { HealthView, ManagerInfo } from "../../shared/src/types.ts";
import { AccountPage } from "./AccountPage.tsx";
import { api } from "./api.ts";
import { SignIn } from "./SignIn.tsx";
import { WorklistPage } from "./WorklistPage.tsx";

type Session = { token: string; manager: ManagerInfo };

// Storage can be blocked (private mode); the app still works, it just forgets on refresh.
function remember(key: string, value: string) {
  try {
    value ? localStorage.setItem(key, value) : localStorage.removeItem(key);
  } catch {}
}
function recall(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
const salonInUrl = () => Number(/^#salon-(\d+)$/.exec(location.hash)?.[1]) || null;

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [restoring, setRestoring] = useState(() => recall("token") !== "");
  const [accountId, setAccountId] = useState(salonInUrl);
  // "" means today; the API decides what today is in London.
  const [asOf, setAsOf] = useState(() => recall("asOf"));
  const [view, setView] = useState<HealthView>(() => recall("view") === "live" ? "live" : "morning");

  const [visit, setVisit] = useState(0);
  const listScroll = useRef(0);

  // The list stays mounted behind an account, so filter, search and scroll position survive.
  useLayoutEffect(() => {
    scrollTo(0, accountId === null ? listScroll.current : 0);
  }, [accountId]);

  useEffect(() => {
    history.scrollRestoration = "manual";
    const onHash = () => {
      const next = salonInUrl();
      setAccountId(next);
      if (next === null) setVisit((n) => n + 1);
    };
    addEventListener("hashchange", onHash);
    const token = recall("token");
    if (token) {
      api.me(token).then(
        (manager) => setSession({ token, manager }),
        () => {},
      ).finally(() => setRestoring(false));
    }
    return () => removeEventListener("hashchange", onHash);
  }, []);

  if (restoring) return <main aria-live="polite">Signing in…</main>;
  if (!session) {
    return (
      <SignIn
        onSignedIn={(token, manager) => {
          remember("token", token);
          setSession({ token, manager });
        }}
      />
    );
  }

  function signOut() {
    remember("token", "");
    remember("asOf", "");
    location.hash = "";
    setAsOf("");
    setSession(null);
  }

  return (
    <>
      <header>
        <strong className="brand">Lumen Supply</strong>
        <span>
          {session.manager.name}{" "}
          <button className="link" onClick={signOut}>
            Sign out
          </button>
        </span>
      </header>
      <main>
        <div hidden={accountId !== null}>
          <WorklistPage
            token={session.token}
            asOf={asOf}
            visit={visit}
            view={view}
            onViewChange={(nextView) => {
              remember("view", nextView);
              setView(nextView);
            }}
            onAsOf={(date) => {
              remember("asOf", date);
              setAsOf(date);
            }}
            onOpen={(id) => {
              listScroll.current = scrollY;
              location.hash = `salon-${id}`;
            }}
          />
        </div>
        {accountId !== null && (
          <AccountPage
            key={accountId}
            token={session.token}
            accountId={accountId}
            asOf={asOf}
            view={view}
            onViewChange={(nextView) => {
              remember("view", nextView);
              setView(nextView);
            }}
            onOpenAccount={(id) => {
              location.hash = `salon-${id}`;
            }}
            onBack={() => {
              location.hash = "";
            }}
          />
        )}
      </main>
    </>
  );
}
