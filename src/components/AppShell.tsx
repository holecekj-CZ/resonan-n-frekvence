import { Link, useRouterState } from "@tanstack/react-router";
import { Activity, Bluetooth, History, LayoutDashboard, SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { formatConnectionStateCs, useDevice } from "@/lib/device/DeviceContext";

const NAV_ITEMS = [
  { to: "/", label: "Přehled", icon: LayoutDashboard },
  { to: "/device", label: "Zařízení", icon: Bluetooth },
  { to: "/protocols", label: "Protokoly", icon: SlidersHorizontal },
  { to: "/measure", label: "Měření", icon: Activity },
  { to: "/history", label: "Historie", icon: History },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { connectionState, currentHrBpm, isSimulated } = useDevice();

  const statusDotClass =
    connectionState === "streaming"
      ? "bg-signal-good"
      : connectionState === "connected" || connectionState === "scanning" || connectionState === "connecting"
        ? "bg-signal-warn"
        : connectionState === "interrupted" || connectionState === "error"
          ? "bg-signal-bad"
          : "bg-muted-foreground/40";

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight text-foreground">
              <Activity className="h-5 w-5 text-primary" />
              <span>Rezonance HRV</span>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
                const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
                return (
                  <Link
                    key={to}
                    to={to}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <Link
            to="/device"
            className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium hover:bg-muted transition-colors"
          >
            <span className={`h-2 w-2 rounded-full ${statusDotClass}`} />
            <span>{formatConnectionStateCs(connectionState)}</span>
            {currentHrBpm !== null && (
              <span className="font-mono tabular-nums text-foreground font-semibold">
                {currentHrBpm} BPM
              </span>
            )}
            {isSimulated && (
              <span className="rounded bg-signal-simulated px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-signal-simulated-foreground">
                Simulace
              </span>
            )}
          </Link>
        </div>

      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-6">{children}</main>

        <nav
          aria-label="Mobilní navigace"
          className="fixed inset-x-0 bottom-0 z-40 flex md:hidden items-center justify-around border-t border-border px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] bg-card"
        >
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            const active = to === "/" ? pathname === "/" : pathname.startsWith(to);
            return (
              <Link
                key={to}
                to={to}
                className={`flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1 text-[11px] font-medium ${
                  active ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </Link>
            );
          })}
        </nav>
    </div>
  );
}