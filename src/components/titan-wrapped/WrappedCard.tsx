import type { CSSProperties, ReactNode } from "react";

import {
  activityColors,
  activityDays,
  coversWholeYear,
  dayColor,
  formatDay,
  formatHours,
  formatKm,
  formatNumber,
  formatPace,
  monthName,
  shortMonthName,
  strengthByWeek,
  weekdayName,
  wrappedCards,
  yearGrid,
  type WrappedCardName,
} from "@/lib/titan-wrapped";
import type { TitanWrapped } from "@/server/titan";

/**
 * Cards are drawn on a 1080-unit square. The image route turns units into pixels; the page turns
 * them into a share of the card's width, so both show the same layout.
 */
export type Units = { mode: "image"; scale: number } | { mode: "html" };

const colors = {
  paper: "#f6f6f8",
  card: "#fdfdfe",
  ink: "#24242b",
  muted: "#70707e",
  line: "rgba(36, 36, 43, 0.09)",
  empty: "#e9e9ee",
  future: "#f1f1f4",
  purple: "#7752ed",
  purpleSoft: "#ddd5fb",
};

const cardSize = 1080;
const padding = 80;
const inner = cardSize - padding * 2;

const unit = (units: Units) => (value: number) => (units.mode === "image" ? `${value * units.scale}px` : `calc(var(--u) * ${value})`);

type Props = { wrapped: TitanWrapped; units: Units };
type Unit = ReturnType<typeof unit>;

const Svg = ({ units, width, height, children }: { units: Units; width: number; height: number; children: ReactNode }) => {
  const u = unit(units);
  return units.mode === "image" ? (
    <svg width={width * units.scale} height={height * units.scale} viewBox={`0 0 ${width} ${height}`}>{children}</svg>
  ) : (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ display: "block", width: u(width), height: u(height) }} aria-hidden="true">{children}</svg>
  );
};

const Eyebrow = ({ u, color, children }: { u: Unit; color: string; children: ReactNode }) => (
  <div style={{ display: "flex", alignItems: "center", gap: u(14), color: colors.ink, fontSize: u(24), fontWeight: 600, letterSpacing: u(2.6) }}>
    <div style={{ display: "flex", width: u(16), height: u(16), borderRadius: u(4), background: color }} />
    <span>{children}</span>
  </div>
);

const Hero = ({ u, value, label, detail }: { u: Unit; value: string; label: string; detail?: string }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: u(18) }}>
    <div style={{ display: "flex", alignItems: "flex-end", gap: u(20) }}>
      <span style={{ fontSize: u(176), fontWeight: 600, letterSpacing: u(-10), lineHeight: 0.86 }}>{value}</span>
      <span style={{ paddingBottom: u(6), color: colors.muted, fontSize: u(44), fontWeight: 500, letterSpacing: u(-1.4) }}>{label}</span>
    </div>
    {detail && <span style={{ color: colors.muted, fontSize: u(30), fontWeight: 500 }}>{detail}</span>}
  </div>
);

const Rows = ({ u, rows }: { u: Unit; rows: [string, string][] }) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    {rows.map(([label, value]) => (
      <div key={label} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: u(24), padding: `${u(15)} 0`, borderTop: `${u(2)} solid ${colors.line}`, fontSize: u(30) }}>
        <span style={{ color: colors.muted, fontWeight: 500 }}>{label}</span>
        <span style={{ fontWeight: 600 }}>{value}</span>
      </div>
    ))}
  </div>
);

/** Every day of the year as one square, weeks as columns. `only` keeps one activity's days. */
const YearGrid = ({ wrapped, units, width, only }: Props & { width: number; only?: { bit: number; color: string } }) => {
  const u = unit(units);
  const { columns, cells, months } = yearGrid(wrapped);
  const step = width / columns;
  const size = step * 0.8;
  const fill = (value: number | null) => {
    if (value === null) return colors.future;
    if (only) return value & only.bit ? only.color : colors.empty;
    return dayColor(value) ?? colors.empty;
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: u(12) }}>
      <div style={{ display: "flex", position: "relative", height: u(22), color: colors.muted, fontSize: u(20), fontWeight: 500 }}>
        {months.map(({ month, column }) => (
          <span key={month} style={{ position: "absolute", left: u(column * step), top: 0 }}>{shortMonthName(month + 1)}</span>
        ))}
      </div>
      <Svg units={units} width={width} height={step * 7}>
        {cells.map((cell, index) => (
          <rect key={index} x={cell.column * step} y={cell.row * step} width={size} height={size} rx={size * 0.22} fill={fill(cell.value)} />
        ))}
      </Svg>
    </div>
  );
};

const YearCard = ({ wrapped, units }: Props) => {
  const u = unit(units);
  const counts = activityDays(wrapped.days);
  const legend = [
    { color: activityColors.strength, label: `${formatNumber(counts.strength)} lifting` },
    { color: activityColors.run, label: `${formatNumber(counts.run)} running` },
    { color: activityColors.walk, label: `${formatNumber(counts.walk)} walking` },
  ];
  return (
    <>
      <Eyebrow u={u} color={colors.purple}>YOUR YEAR</Eyebrow>
      <Hero u={u} value={formatNumber(wrapped.activeDays)} label="active days" detail={`out of ${formatNumber(wrapped.days.length)}${coversWholeYear(wrapped) ? "" : " so far"}`} />
      <YearGrid wrapped={wrapped} units={units} width={inner} />
      <div style={{ display: "flex", gap: u(36), color: colors.muted, fontSize: u(28), fontWeight: 500 }}>
        {legend.map((item) => (
          <div key={item.label} style={{ display: "flex", alignItems: "center", gap: u(12) }}>
            <div style={{ display: "flex", width: u(18), height: u(18), borderRadius: u(4), background: item.color }} />
            <span>{item.label} days</span>
          </div>
        ))}
      </div>
    </>
  );
};

const StrengthCard = ({ wrapped, units }: Props) => {
  const u = unit(units);
  const { strength, lifting } = wrapped;
  const weeks = strengthByWeek(wrapped);
  const chartHeight = 96;
  const step = inner / Math.max(weeks.length, 26);
  const rows: [string, string][] = [
    ["Weeks with 3+ sessions", `${formatNumber(strength.weeksAtThree)} of ${formatNumber(strength.weeks)}`],
  ];
  if (strength.bestMonth) rows.push(["Best month", `${monthName(strength.bestMonth.month)} · ${formatNumber(strength.bestMonth.days)} days`]);
  if (strength.favouriteWeekday) rows.push(["Favourite day", weekdayName(strength.favouriteWeekday)]);
  if (lifting) rows.push([`Logged in Titan since ${formatDay(lifting.since)}`, `${formatNumber(lifting.sets)} sets · ${formatNumber(lifting.volumeKg)} kg`]);
  return (
    <>
      <Eyebrow u={u} color={activityColors.strength}>STRENGTH</Eyebrow>
      <Hero u={u} value={formatNumber(strength.days)} label="days lifting" detail={`${formatHours(strength.minutes)} hours`} />
      <Svg units={units} width={inner} height={chartHeight}>
        {weeks.map((count, index) => {
          const height = Math.max((count / 7) * chartHeight, 4);
          return <rect key={index} x={index * step} y={chartHeight - height} width={step * 0.72} height={height} rx={Math.min(step * 0.2, 4)} fill={activityColors.strength} fillOpacity={count >= 3 ? 1 : 0.28} />;
        })}
      </Svg>
      <Rows u={u} rows={rows} />
    </>
  );
};

const LiftsCard = ({ wrapped, units }: Props) => {
  const u = unit(units);
  const [top] = wrapped.lifts;
  if (!top) return <><Eyebrow u={u} color={activityColors.strength}>HEAVIEST LIFTS</Eyebrow><Hero u={u} value="0" label="lifts" detail="None logged in Titan yet." /></>;
  return (
    <>
      <Eyebrow u={u} color={activityColors.strength}>HEAVIEST LIFTS</Eyebrow>
      <Hero u={u} value={formatNumber(top.kg, 1)} label="kg" detail={top.perHand ? `${top.exercise} · per hand` : top.exercise} />
      <div style={{ display: "flex", flexDirection: "column" }}>
        {wrapped.lifts.map((lift, index) => (
          <div key={index} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: u(32), padding: `${u(15)} 0`, borderTop: `${u(2)} solid ${colors.line}`, fontSize: u(30) }}>
            {/* Exercise names run to 80 characters, so one line each with an ellipsis keeps six rows in the card. */}
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", color: colors.muted, fontWeight: 500 }}>{lift.exercise}</span>
            <span style={{ display: "flex", gap: u(14), flexShrink: 0 }}>
              <span style={{ fontWeight: 600 }}>{formatNumber(lift.kg, 1)} kg</span>
              <span style={{ color: colors.muted }}>× {formatNumber(lift.reps)}{lift.perHand ? " · per hand" : ""}</span>
            </span>
          </div>
        ))}
      </div>
    </>
  );
};

const RunningCard = ({ wrapped, units }: Props) => {
  const u = unit(units);
  const { runs } = wrapped;
  if (runs.count === 0) return <><Eyebrow u={u} color={activityColors.run}>RUNNING</Eyebrow><Hero u={u} value="0" label="runs" detail="No runs recorded yet." /></>;
  const pace = formatPace(runs.minutes, runs.km);
  const rows: [string, string][] = [
    ["Longest run", `${formatKm(runs.longestKm)} km`],
    ["Average run", `${formatKm(runs.km / runs.count)} km`],
  ];
  if (pace) rows.push(["Average pace", `${pace} /km`]);
  const types = [
    { label: "Easy", minutes: runs.minutesByType.easy, opacity: 1 },
    { label: "Long", minutes: runs.minutesByType.long, opacity: 0.66 },
    { label: "Speed", minutes: runs.minutesByType.speed, opacity: 0.4 },
    { label: "Other", minutes: runs.minutesByType.untyped, opacity: 0.18 },
  ].filter((type) => type.minutes > 0);
  const typedMinutes = types.reduce((sum, type) => sum + type.minutes, 0);
  return (
    <>
      <Eyebrow u={u} color={activityColors.run}>RUNNING</Eyebrow>
      <Hero u={u} value={formatKm(runs.km)} label="km" detail={`${formatNumber(runs.count)} runs · ${formatHours(runs.minutes)} hours`} />
      {typedMinutes > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: u(18) }}>
          <div style={{ display: "flex", height: u(34), gap: u(4), borderRadius: u(8), overflow: "hidden" }}>
            {types.map((type) => (
              <div key={type.label} style={{ display: "flex", width: `${(type.minutes / typedMinutes) * 100}%`, background: activityColors.run, opacity: type.opacity }} />
            ))}
          </div>
          <div style={{ display: "flex", gap: u(32), color: colors.muted, fontSize: u(26), fontWeight: 500 }}>
            {types.map((type) => (
              <span key={type.label}>{type.label} {Math.round((type.minutes / typedMinutes) * 100)}%</span>
            ))}
          </div>
        </div>
      )}
      <Rows u={u} rows={rows} />
    </>
  );
};

const WalkingCard = ({ wrapped, units }: Props) => {
  const u = unit(units);
  const { walks, steps } = wrapped;
  const rows: [string, string][] = [];
  if (steps.days > 0) {
    rows.push(["Steps", formatNumber(steps.total)]);
    rows.push(["Daily average", `${formatNumber(steps.total / steps.days)} over ${formatNumber(steps.days)} days`]);
  }
  if (steps.best) rows.push(["Best day", `${formatNumber(steps.best.steps)} · ${formatDay(steps.best.date)}`]);
  return (
    <>
      <Eyebrow u={u} color={activityColors.walk}>WALKING AND STEPS</Eyebrow>
      <Hero u={u} value={formatKm(walks.km)} label="km walked" detail={`${formatNumber(walks.count)} walks · ${formatHours(walks.minutes)} hours`} />
      <YearGrid wrapped={wrapped} units={units} width={inner} only={{ bit: 4, color: activityColors.walk }} />
      {rows.length > 0 && <Rows u={u} rows={rows} />}
    </>
  );
};

const GymCard = ({ wrapped, units }: Props) => {
  const u = unit(units);
  const { visits } = wrapped;
  const years = visits.byYear.slice(-8);
  const most = Math.max(...years.map((entry) => entry.visits), 1);
  const chartHeight = 200;
  const previous = visits.byYear.find((entry) => entry.year === String(Number(wrapped.year) - 1));
  const total = visits.byYear.reduce((sum, entry) => sum + entry.visits, 0);
  const rows: [string, string][] = [];
  if (visits.byYear.length > 1) rows.push([`Since ${visits.byYear[0].year}`, `${formatNumber(total)} check-ins`]);
  // Against last year's full total, a part year would always look like a drop.
  if (previous && previous.visits > 0 && coversWholeYear(wrapped)) {
    const change = Math.round(((visits.count - previous.visits) / previous.visits) * 100);
    rows.push([`Compared with ${previous.year}`, `${change > 0 ? "+" : ""}${change}%`]);
  }
  return (
    <>
      <Eyebrow u={u} color={colors.purple}>AT THE GYM</Eyebrow>
      <Hero u={u} value={formatNumber(visits.count)} label="check-ins" />
      {years.length > 0 && (
        <div style={{ display: "flex", alignItems: "flex-end", gap: u(20), height: u(chartHeight + 80) }}>
          {years.map((entry) => {
            const current = entry.year === wrapped.year;
            return (
              <div key={entry.year} style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", gap: u(12), fontSize: u(24), fontWeight: 600 }}>
                <span style={{ color: current ? colors.ink : colors.muted }}>{formatNumber(entry.visits)}</span>
                <div style={{ display: "flex", width: "100%", height: u(Math.max((entry.visits / most) * chartHeight, 6)), borderRadius: u(10), background: current ? colors.purple : colors.purpleSoft }} />
                <span style={{ color: colors.muted, fontWeight: 500 }}>{entry.year}</span>
              </div>
            );
          })}
        </div>
      )}
      {rows.length > 0 && <Rows u={u} rows={rows} />}
    </>
  );
};

const cardBodies: Record<WrappedCardName, (props: Props) => ReactNode> = {
  year: YearCard,
  strength: StrengthCard,
  lifts: LiftsCard,
  running: RunningCard,
  walking: WalkingCard,
  gym: GymCard,
};

export const cardTitles: Record<WrappedCardName, string> = {
  year: "Your year",
  strength: "Strength",
  lifts: "Heaviest lifts",
  running: "Running",
  walking: "Walking and steps",
  gym: "At the gym",
};

const Wordmark = ({ u, size }: { u: Unit; size: number }) => (
  <span style={{ fontFamily: "Rubik Marker Hatch", fontSize: u(size), letterSpacing: u(size * -0.08), lineHeight: 1 }}>Osa</span>
);

/** One square card: a header, the card's numbers and a footer with the page address. */
export const WrappedCard = ({ wrapped, units, card }: Props & { card: WrappedCardName }) => {
  const u = unit(units);
  const Body = cardBodies[card];
  const root: CSSProperties = {
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    boxSizing: "border-box",
    width: u(cardSize),
    height: u(cardSize),
    padding: u(padding),
    background: colors.card,
    color: colors.ink,
    fontFamily: "Inter",
    fontWeight: 500,
    // Browsers and the image renderer default to different line heights; this keeps them equal.
    lineHeight: 1.2,
  };
  return (
    <div style={root}>
      <div style={{ display: "flex", justifyContent: "space-between", color: colors.muted, fontSize: u(24), fontWeight: 600, letterSpacing: u(2.4) }}>
        <span>TITAN WRAPPED {wrapped.year}</span>
        <span>{coversWholeYear(wrapped) ? `${wrappedCards.indexOf(card) + 1} / ${wrappedCards.length}` : `THROUGH ${formatDay(wrapped.through).toUpperCase()}`}</span>
      </div>
      <div style={{ display: "flex", flex: 1, flexDirection: "column", gap: u(36), paddingTop: u(72) }}>
        <Body wrapped={wrapped} units={units} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: colors.muted, fontSize: u(24), fontWeight: 500 }}>
        <span style={{ color: colors.ink }}><Wordmark u={u} size={48} /></span>
        <span>glamboyosa.xyz/titan/wrapped/{wrapped.year}</span>
      </div>
    </div>
  );
};

/** The 1200 × 630 link preview: the year's headline number over its grid. */
export const WrappedPreview = ({ wrapped }: { wrapped: TitanWrapped }) => {
  const units: Units = { mode: "image", scale: 1 };
  const u = unit(units);
  const counts = activityDays(wrapped.days);
  return (
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", boxSizing: "border-box", width: u(1200), height: u(630), padding: u(64), background: colors.card, color: colors.ink, fontFamily: "Inter", fontWeight: 500 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: colors.muted, fontSize: u(20), fontWeight: 600, letterSpacing: u(2.2) }}>
        <span>TITAN WRAPPED {wrapped.year}</span>
        <span style={{ color: colors.ink }}><Wordmark u={u} size={40} /></span>
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: u(32) }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: u(18) }}>
          <span style={{ fontSize: u(150), fontWeight: 600, letterSpacing: u(-8.5), lineHeight: 0.86 }}>{formatNumber(wrapped.activeDays)}</span>
          <span style={{ paddingBottom: u(4), color: colors.muted, fontSize: u(36), letterSpacing: u(-1) }}>active days</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: u(8), color: colors.muted, fontSize: u(22) }}>
          <span><span style={{ color: activityColors.strength, fontWeight: 600 }}>{formatNumber(counts.strength)}</span> lifting</span>
          <span><span style={{ color: activityColors.run, fontWeight: 600 }}>{formatNumber(counts.run)}</span> running</span>
          <span><span style={{ color: activityColors.walk, fontWeight: 600 }}>{formatNumber(counts.walk)}</span> walking</span>
        </div>
      </div>
      <YearGrid wrapped={wrapped} units={units} width={1072} />
    </div>
  );
};

/** A 1200 × 630 video frame: the card's title beside the card itself. */
export const WrappedFrame = ({ wrapped, card }: { wrapped: TitanWrapped; card: WrappedCardName }) => {
  const u = unit({ mode: "image", scale: 1 });
  return (
    <div style={{ display: "flex", width: u(1200), height: u(630), background: colors.paper, color: colors.ink, fontFamily: "Inter", fontWeight: 500 }}>
      <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "space-between", padding: u(56) }}>
        <span style={{ color: colors.muted, fontSize: u(18), fontWeight: 600, letterSpacing: u(2) }}>TITAN WRAPPED {wrapped.year}</span>
        <span style={{ fontSize: u(64), fontWeight: 600, letterSpacing: u(-3), lineHeight: 1 }}>{cardTitles[card]}</span>
        <span style={{ color: colors.muted, fontSize: u(20) }}>glamboyosa.xyz/titan/wrapped/{wrapped.year}</span>
      </div>
      <WrappedCard wrapped={wrapped} card={card} units={{ mode: "image", scale: 630 / cardSize }} />
    </div>
  );
};
