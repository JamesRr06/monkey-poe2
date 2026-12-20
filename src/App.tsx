import { useCallback, useEffect, useState } from "react";
import { BuildView } from "./components/BuildView";
import { PriceCheck } from "./components/PriceCheck";
import { CraftGuide } from "./components/CraftGuide";
import { SUPPORTED_SITE_LABELS, looksLikeUrl } from "./lib/pob/links";
import { loadBuild } from "./lib/pob/load";
import type { Build } from "./lib/pob/parse";

export function App() {
  const [input, setInput] = useState("");
  const [build, setBuild] = useState<Build | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState<"build" | "price">(() => (window.location.hash === "#price" ? "price" : "build"));

  useEffect(() => {
    const onHash = () => setPage(window.location.hash === "#price" ? "price" : "build");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const open = useCallback(async (value: string) => {
    setLoading(true);
    setError(null);
    try {
      const b = await loadBuild(value);
      setBuild(b);
      // Links are short, so put them in the address bar: friends can share the page itself.
      const url = new URL(window.location.href);
      if (looksLikeUrl(value)) url.searchParams.set("build", value.trim());
      else url.searchParams.delete("build");
      window.history.replaceState(null, "", url);
    } catch (e) {
      setBuild(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const shared = new URLSearchParams(window.location.search).get("build");
    if (shared) {
      setInput(shared);
      void open(shared);
    }
  }, [open]);

  return (
    <>
      <header className="site-header">
        <h1>Monkey PoE2</h1>
        <p>Free helper tools for Path of Exile 2 players</p>
      </header>

      <nav className="site-nav">
        <a href="#build" aria-current={page === "build" ? "page" : undefined}>Build &amp; crafting</a>
        <a href="#price" aria-current={page === "price" ? "page" : undefined}>Price check</a>
      </nav>

      <main>
        {page === "price" && <PriceCheck />}
        {page === "build" && (
        <>
        <section className="card import">
          <h2>View a build</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void open(input);
            }}
          >
            <label htmlFor="build-input">
              Paste a Path of Building (PoE2) code, or a link from {SUPPORTED_SITE_LABELS.join(", ")}.
            </label>
            <textarea
              id="build-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="https://pobb.in/…  or  eNrtfW1z2…"
              rows={3}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
            />
            <button type="submit" disabled={loading || !input.trim()}>
              {loading ? "Loading…" : "Show build"}
            </button>
          </form>
          {error && <p className="error" role="alert">{error}</p>}
          <details className="help">
            <summary>On PS5 or without Path of Building?</summary>
            <p>
              Your PS5 characters are visible on pathofexile.com once your PSN account is linked. On any PC or phone, open{" "}
              <a href="https://pob.cool/poe2" target="_blank" rel="noreferrer">pob.cool</a>, import your character, then export
              the build as a pobb.in link and paste it here.
            </p>
          </details>
        </section>

        {build && <BuildView build={build} />}

        <CraftGuide build={build} />
        </>
        )}
      </main>

      <footer className="site-footer">
        <p>
          Monkey PoE2 is a free, fan-made tool. It is not affiliated with or endorsed by Grinding Gear Games.
          Path of Exile and its content are trademarks of Grinding Gear Games.
        </p>
        <p>
          Passive tree data from Grinding Gear Games' official{" "}
          <a href="https://github.com/grindinggear/poe2-skilltree-export" target="_blank" rel="noreferrer">tree export</a>.
          Item prices from <a href="https://poe.ninja/poe2/economy" target="_blank" rel="noreferrer">poe.ninja</a>.
          Crafting tiers and bases from Path of Building PoE2's data files. Build codes from{" "}
          <a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2" target="_blank" rel="noreferrer">Path of Building PoE2</a>.
        </p>
      </footer>
    </>
  );
}
