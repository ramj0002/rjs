"use client";
import { useLayoutEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { categories, projects, type Category } from "@/content/projects";
import { plates } from "./plates";
import Halftone from "./Halftone";
import BagPlate from "./BagPlate";

// Project cards: a drawn plate (or halftone image), key numbers, tools and a link.
// One project per row: plate on the left, details on the right.

export default function WorkGrid() {
  const [filter, setFilterState] = useState<Category | "All">("All");
  // Remember the chosen filter (in the address and for this tab), so going back to the
  // home page from a project returns to the same filtered list.
  const slug = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const all: (Category | "All")[] = ["All", ...categories];
  useLayoutEffect(() => {
    const fromUrl = new URLSearchParams(location.search).get("f");
    let saved: string | null = null;
    try { saved = sessionStorage.getItem("work-filter"); } catch {}
    const want = fromUrl ?? saved;
    const match = all.find((c) => slug(c) === want);
    if (match && match !== "All") setFilterState(match);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const setFilter = (c: Category | "All") => {
    setFilterState(c);
    try { sessionStorage.setItem("work-filter", slug(c)); } catch {}
    const url = new URL(location.href);
    if (c === "All") url.searchParams.delete("f"); else url.searchParams.set("f", slug(c));
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  };
  // The dot sculpture above asks for a category with a "work-filter" event.
  useLayoutEffect(() => {
    const on = (e: Event) => setFilter((e as CustomEvent<Category>).detail);
    window.addEventListener("work-filter", on);
    return () => window.removeEventListener("work-filter", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const router = useRouter();
  // Click anywhere on a card to open the project (the link inside still works for keyboards).
  const open = (e: React.MouseEvent, link: string, internal: boolean) => {
    if ((e.target as HTMLElement).closest("a")) return;
    if (window.getSelection()?.toString()) return; // don't hijack text selection
    if (internal && !(e.metaKey || e.ctrlKey)) router.push(link);
    else window.open(link, "_blank", "noopener");
  };
  const shown = (p: (typeof projects)[number]) => filter === "All" || p.category === filter;
  const firstShown = projects.find(shown);
  // Each category's colour from the original site ("All" stays blue).
  const themeOf: Record<Category, string> = {
    "Product / UX": "pink", "AI / Data": "purple", "Creative Tech": "teal", "Spatial / 3D": "yellow", "Visual / Artwork": "red",
  };
  const count = (c: Category | "All") => (c === "All" ? projects.length : projects.filter((p) => p.category === c).length);

  return (
    <section className="work" id="work">
      <div className="work-head">
        <h2 className="display">work</h2>
        <div className="filters" role="toolbar" aria-label="Filter projects">
          {(["All", ...categories] as const).map((c) => (
            <button key={c} aria-pressed={filter === c} className={`${c === "All" ? "" : `t-${themeOf[c]}`}${filter === c ? " on" : ""}`} onClick={() => setFilter(c)}>
              {c}
              <span className="n">{count(c)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="cards">
        {/* Every card is always rendered. Hidden ones are stacked invisibly in the first
            row so they still count toward the shared row height: every card keeps the
            same size whichever filter is on. */}
        {projects.map((p) => {
          const fig = projects.indexOf(p) + 1;
          const visible = shown(p);
          const pin = !visible || p === firstShown;
          const internal = p.link.startsWith("/");
          const LinkEl = internal ? Link : "a";
          return (
            <article
              key={p.id}
              className={`card t-${p.theme}${visible ? "" : " ghost"}`}
              style={pin ? { gridArea: "1 / 1" } : undefined}
              aria-hidden={!visible}
              inert={!visible}
              onClick={(e) => open(e, p.link, internal)}
            >
              <div className="plate">
                {p.image ? (
                  <Halftone src={p.image} alt={p.title} color="currentColor" cell={6} />
                ) : p.id === "bag" ? (
                  <div className="plate-svg"><BagPlate /></div>
                ) : (
                  <div className="plate-svg" role="img" aria-label={`Drawing for ${p.title}`}
                    dangerouslySetInnerHTML={{ __html: plates[p.id]?.() ?? "" }} />
                )}
                <span className="fig display">{String(fig).padStart(2, "0")}</span>
              </div>
              <div className="card-body">
                <p className="cat"><em>{p.category}</em></p>
                <h3 className="display">{p.title}</h3>
                <p className="summary">{p.summary}</p>
                <div className="facts">
                  {p.facts.map(([big, small]) => (
                    <div key={big}>
                      <b className="display">{big}</b>
                      <span>{small}</span>
                    </div>
                  ))}
                </div>
                <ul className="tools">
                  {p.tools.map((t) => <li key={t}>{t}</li>)}
                </ul>
                <LinkEl
                  className="more"
                  href={p.link}
                  {...(internal ? {} : { target: "_blank", rel: "noreferrer" })}
                >
                  {p.linkLabel} <span aria-hidden>→</span>
                </LinkEl>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
