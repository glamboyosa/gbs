import { useRef, useState, type MouseEvent } from "react";
import type { GamingGame } from "@/types";
import { searchGames } from "@/lib/gaming-search";
import { getRecentGamingActivity } from "@/lib/gaming-activity";
import "@/styles/gaming.css";

const hours = (seconds: number | null) =>
  seconds === null
    ? null
    : seconds < 3600
      ? `${Math.floor(seconds / 60)}m played`
      : `${Math.round(seconds / 3600)}h played`;
const playedDate = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
const Artwork = ({ game }: { game: GamingGame }) => (
  <div className="game-art">
    <span aria-hidden="true">{game.title}</span>
    {game.imageUrl && (
      <img
        src={game.imageUrl}
        alt=""
        width="640"
        height="640"
        loading="lazy"
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
    )}
  </div>
);

export const GamingLibrary = ({ games }: { games: GamingGame[] }) => {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [selected, setSelected] = useState<GamingGame | null>(null);
  const [recommendation, setRecommendation] = useState<GamingGame | null>(null);
  const spray = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const recent = getRecentGamingActivity(games);
  const matches = searchGames(games, query).filter(
    (game) => filter === "all" || game.source === filter,
  );
  const suggestions = matches.slice(0, 6);
  const showSuggestions = searchOpen && query.trim().length > 0;
  const visible = [...matches].sort((a, b) =>
    sort === "hours"
      ? (b.playedSeconds ?? -1) - (a.playedSeconds ?? -1)
      : sort === "title"
        ? a.title.localeCompare(b.title)
        : (b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0) -
          (a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0),
  );
  const open = (game: GamingGame) => {
    setSearchOpen(false);
    setSelected(game);
    dialog.current?.showModal();
  };
  const shuffle = (event: MouseEvent<HTMLButtonElement>) => {
    setRecommendation(games[Math.floor(Math.random() * games.length)]);
    const layer = spray.current;
    if (!layer || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const animation of layer.getAnimations({ subtree: true })) animation.cancel();
    layer.replaceChildren();
    const bounds = event.currentTarget.getBoundingClientRect();
    const artwork = games.flatMap((game) => (game.imageUrl ? [game.imageUrl] : []));
    if (!artwork.length) return;
    const distance = Math.min(innerWidth * 0.65, 600);
    for (let index = 0; index < 60; index += 1) {
      const cover = document.createElement("img");
      cover.src = artwork[Math.floor(Math.random() * artwork.length)];
      cover.alt = "";
      cover.style.left = `${bounds.left + bounds.width / 2}px`;
      cover.style.top = `${bounds.top + bounds.height / 2}px`;
      layer.append(cover);
      const x = (Math.random() - 0.5) * distance * 2;
      const y = -80 - Math.random() * 300;
      const rotate = (Math.random() - 0.5) * 500;
      const animation = cover.animate(
        [
          { transform: "translate(-50%, -50%) scale(0.25)", opacity: 0 },
          {
            transform: `translate(calc(-50% + ${x * 0.65}px), ${y}px) rotate(${rotate * 0.5}deg) scale(1)`,
            opacity: 1,
            offset: 0.45,
          },
          {
            transform: `translate(calc(-50% + ${x}px), ${y + 420}px) rotate(${rotate}deg) scale(0.6)`,
            opacity: 0,
          },
        ],
        {
          duration: 1000 + Math.random() * 400,
          easing: "cubic-bezier(0.2,0.65,0.35,1)",
          delay: index * 3,
        },
      );
      animation.onfinish = () => cover.remove();
    }
  };
  return (
    <>
      <div className="gaming-heading">
        <h1>
          Press play<span>.</span>
        </h1>
        <button className="gaming-shuffle" onClick={shuffle} disabled={!games.length}>
          <span aria-hidden="true">⤨</span> Shuffle
        </button>
      </div>
      <div className="gaming-recent">
        {["PS5", "Switch 2"].map((platform) => {
          const game = platform === "PS5" ? recent.ps5 : recent.nintendo;
          return (
            <section key={platform} className="recent-game">
              <p className="eyebrow">LAST PLAYED ON {platform.toUpperCase()}</p>
              {game ? (
                <button onClick={() => open(game)}>
                  <Artwork game={game} />
                  <div>
                    <h2>{game.title}</h2>
                    <p>{hours(game.playedSeconds) ?? playedDate(game.lastPlayedAt!)}</p>
                  </div>
                </button>
              ) : (
                <div className="recent-empty">
                  <h2>{platform}</h2>
                  <p>No played activity imported yet.</p>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <div className="shuffle-result" role="status" aria-live="polite">
        {recommendation && (
          <button onClick={() => open(recommendation)}>
            <span>Your next game</span>
            <strong>{recommendation.title}</strong>
            <span>{recommendation.platform} · View game</span>
          </button>
        )}
      </div>
      <section aria-labelledby="library-heading">
        <div className="library-heading">
          <h2 id="library-heading">
            The collection <span>{games.length}</span>
          </h2>
          <label className="gaming-sort">
            Sort by
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="recent">Recently played</option>
              <option value="hours">Hours played</option>
              <option value="title">Title</option>
            </select>
          </label>
        </div>
        <div className="gaming-toolbar">
          <div className="gaming-filters" role="group" aria-label="Platform">
            {[
              ["all", "All games"],
              ["playstation", "PlayStation"],
              ["nintendo", "Nintendo"],
            ].map(([value, label]) => (
              <button
                key={value}
                aria-pressed={filter === value}
                onClick={() => {
                  setFilter(value);
                  setActiveSuggestion(-1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="gaming-search">
            <label className="sr-only" htmlFor="game-search">
              Search games
            </label>
            <input
              id="game-search"
              type="search"
              role="combobox"
              placeholder="Search games"
              autoComplete="off"
              spellCheck={false}
              aria-autocomplete="list"
              aria-expanded={showSuggestions}
              aria-controls="game-search-results"
              aria-activedescendant={
                showSuggestions && activeSuggestion >= 0
                  ? `game-suggestion-${activeSuggestion}`
                  : undefined
              }
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSearchOpen(true);
                setActiveSuggestion(-1);
              }}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setSearchOpen(false)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setSearchOpen(false);
                  return;
                }
                if (!suggestions.length) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setSearchOpen(true);
                  setActiveSuggestion((index: number) =>
                    event.key === "ArrowDown"
                      ? (index + 1) % suggestions.length
                      : (index <= 0 ? suggestions.length : index) - 1,
                  );
                } else if (event.key === "Enter" && showSuggestions) {
                  event.preventDefault();
                  open(suggestions[Math.max(0, activeSuggestion)]);
                }
              }}
            />
            {showSuggestions && (
              <ul
                id="game-search-results"
                role="listbox"
                aria-label="Matching games"
                className="gaming-suggestions"
              >
                {suggestions.map((game, index) => (
                  <li
                    key={game.id}
                    id={`game-suggestion-${index}`}
                    role="option"
                    aria-selected={index === activeSuggestion}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => open(game)}
                  >
                    {game.imageUrl && <img src={game.imageUrl} alt="" width="44" height="44" />}
                    <span>
                      <strong>{game.title}</strong>
                      <small>{game.platform}</small>
                    </span>
                  </li>
                ))}
                {!suggestions.length && <li role="presentation">No matching games.</li>}
              </ul>
            )}
          </div>
        </div>
        <div className="game-grid">
          {visible.map((game) => (
            <button className="game-card" key={game.id} onClick={() => open(game)}>
              <Artwork game={game} />
              <span className="game-platform">{game.platform}</span>
              <h3>{game.title}</h3>
              <p>{game.played ? (hours(game.playedSeconds) ?? "Played") : "Not started"}</p>
            </button>
          ))}
        </div>
        {!visible.length && (
          <div className="gaming-empty">
            <h3>No games here yet.</h3>
            <p>{query ? "Try another title or platform." : "Imported games will appear here."}</p>
            <button
              onClick={() => {
                setFilter("all");
                setQuery("");
              }}
            >
              Show all games
            </button>
          </div>
        )}
      </section>
      <dialog
        ref={dialog}
        className="game-dialog"
        aria-labelledby="game-detail-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <button
          className="game-close"
          aria-label="Close game details"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        {selected && (
          <>
            <Artwork game={selected} />
            <div className="game-detail">
              <p className="eyebrow">{selected.platform}</p>
              <h2 id="game-detail-title">{selected.title}</h2>
              <p>
                {selected.lastPlayedAt
                  ? `Last played ${playedDate(selected.lastPlayedAt)}`
                  : selected.played
                    ? "Played"
                    : "Not started"}
              </p>
              {selected.playedSeconds !== null && <p>{hours(selected.playedSeconds)}</p>}
            </div>
          </>
        )}
      </dialog>
      <div ref={spray} className="cover-spray" aria-hidden="true" />
    </>
  );
};
