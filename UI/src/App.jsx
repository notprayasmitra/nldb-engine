import { useEffect, useMemo, useState } from "react";

const API = import.meta.env.VITE_API_URL ??
  (import.meta.env.PROD ? "/api" : "http://127.0.0.1:8765");

const EXAMPLES = {
  read: [
    ["Active adults", "Show all active users older than 30"],
    ["By role", "Count users by role"],
    ["Newest", "Most recently created 10 users"],
  ],
  write: [
    ["Promote", "Set role to admin for the user with email alice@example.com"],
    ["Deactivate", "Deactivate users who are younger than 18"],
    ["Insert", "Add a user named Sam, age 29, sam@example.com"],
  ],
};

const KEYWORDS = /\b(SELECT|FROM|WHERE|AND|OR|NOT|INSERT|INTO|VALUES|UPDATE|SET|DELETE|ORDER BY|GROUP BY|LIMIT|COUNT|AS|IN|LIKE|IS|NULL|DESC|ASC|CURRENT_TIMESTAMP|BETWEEN|HAVING|DISTINCT)\b/gi;

/* ---------- helpers ---------- */

async function post(path, body) {
  const t0 = performance.now();
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error(`Cannot reach the API at ${API}`), { ms: performance.now() - t0, offline: true });
  }
  const ms = performance.now() - t0;
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) {
    const d = data?.detail;
    throw Object.assign(
      new Error(typeof d === "string" ? d : d ? JSON.stringify(d) : `Request failed (${res.status})`),
      { status: res.status, ms }
    );
  }
  return { data, ms };
}

const clock = (d) => d.toTimeString().slice(0, 8);
const dur = (ms) => (ms == null ? "—" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function statusOf(e) {
  if (e.error) return e.offline ? ["OFFLINE", "bad"] : e.stale ? ["STALE", "bad"] : ["REFUSED", "bad"];
  if (e.phase === "pending") return ["PENDING", ""];
  if (e.phase === "executed") return ["APPLIED", "good"];
  return ["OK", ""];
}

function highlight(line) {
  const out = [];
  const parts = line.split(/('(?:[^']|'')*')/g);
  parts.forEach((p, i) => {
    if (i % 2) { out.push(<span key={i} className="str">{p}</span>); return; }
    let last = 0, m;
    KEYWORDS.lastIndex = 0;
    while ((m = KEYWORDS.exec(p))) {
      if (m.index > last) out.push(p.slice(last, m.index));
      out.push(<span key={`${i}-${m.index}`} className="kw">{m[0]}</span>);
      last = m.index + m[0].length;
    }
    out.push(p.slice(last));
  });
  return out;
}

/* ---------- pieces ---------- */

function Masthead({ up }) {
  return (
    <nav className="mast">
      <span className="mark">NLDB Engine</span>
      <span className="live" data-state={up === null ? "" : up ? "up" : "down"}>
        <i />{up === null ? "checking" : up ? "api up" : "api down"}
      </span>
    </nav>
  );
}

function Figures({ entries }) {
  const reads = entries.filter((e) => !e.error && e.mode === "read").length;
  const applied = entries.filter((e) => e.phase === "executed" || e.phase === "inserted").length;
  const pending = entries.filter((e) => e.phase === "pending").length;
  const refused = entries.filter((e) => e.error && !e.offline).length;
  const gens = entries.filter((e) => e.genMs != null);
  const mean = gens.length ? gens.reduce((a, e) => a + e.genMs, 0) / gens.length : null;
  const items = [
    [entries.length, "requests"],
    [reads, "reads answered"],
    [applied, "writes applied"],
    [pending, "awaiting approval"],
    [refused, "refused"],
    [mean == null ? "—" : dur(mean).replace(" ", " "), "mean generation"],
  ];
  return (
    <section className="figures" aria-label="Session totals">
      {items.map(([v, l]) => (
        <div key={l}><span className="n">{v}</span><span className="l">{l}</span></div>
      ))}
    </section>
  );
}

function SqlBlock({ sql }) {
  const [copied, setCopied] = useState(false);
  const lines = sql.split("\n");
  const copy = async () => {
    try { await navigator.clipboard.writeText(sql); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* ignore */ }
  };
  return (
    <div className="body">
      <div className="body-bar">
        <span>Generated SQL · {plural(lines.length, "line")}</span>
        <button className="link" onClick={copy}>{copied ? "copied" : "copy"}</button>
      </div>
      <ol>{lines.map((l, i) => <li key={i}>{highlight(l)}</li>)}</ol>
    </div>
  );
}

function DataTable({ rows }) {
  if (!rows.length) {
    return <div className="callout"><h3>No rows</h3><p>The query ran and matched nothing.</p></div>;
  }
  const isArr = Array.isArray(rows[0]);
  const heads = isArr ? rows[0].map((_, i) => `col_${i + 1}`) : Object.keys(rows[0]);
  const cells = (r) => (isArr ? r : heads.map((h) => r[h]));
  const numeric = heads.map((_, i) => rows.every((r) => {
    const v = cells(r)[i];
    return v == null || typeof v === "number";
  }));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{heads.map((h, i) => <th key={h} className={numeric[i] ? "num" : ""}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri}>
              {cells(r).map((v, i) =>
                v == null
                  ? <td key={i} className="null">null</td>
                  : <td key={i} className={numeric[i] ? "num" : ""}>{String(v)}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Result({ entry, busy, approver, setApprover, onExecute }) {
  if (!entry) {
    return <div className="empty">Nothing yet. Ask something on the left.</div>;
  }
  const [label, tone] = statusOf(entry);
  const canApprove = entry.phase === "pending" && !entry.error;
  return (
    <div>
      <div className="res-head">
        <b className={tone}>{label}</b>
        <span>{entry.mode}</span>
        <span>{clock(entry.at)}</span>
        {entry.genMs != null && <span>generated in {dur(entry.genMs)}</span>}
        {entry.execMs != null && <span>executed in {dur(entry.execMs)}</span>}
      </div>
      <p className="q">“{entry.question}”</p>

      {entry.sql && <SqlBlock sql={entry.sql} />}

      {entry.error && (
        <div className="callout bad">
          <h3>{entry.offline ? "Offline" : entry.stale ? "Approval no longer valid" : "Refused"}</h3>
          <p>{entry.error}</p>
        </div>
      )}

      {entry.phase === "inserted" && (
        <div className="callout good"><h3>Insert applied</h3><p>The row was written to the database.</p></div>
      )}

      {entry.rows && (
        <div className="data">
          <h2 style={{ fontSize: 20, marginBottom: 10 }}>
            <span className="no">rows</span>{plural(entry.rows.length, "row")}
          </h2>
          <DataTable rows={entry.rows} />
        </div>
      )}

      {entry.phase === "executed" && (
        <div className="callout good">
          <h3>Executed</h3>
          <p>{plural(entry.response.rows_affected, "row")} affected, approved by {entry.response.approved_by}.</p>
        </div>
      )}

      {(canApprove || (entry.hash && entry.phase !== "pending")) && (
        <div className="approve">
          <dl>
            <dt>rows in write-set</dt><dd>{entry.rowCount}</dd>
            <dt>sha-256</dt><dd>{entry.hash}</dd>
          </dl>
          {canApprove && (
            <>
              <p className="note">Execution is rejected if the matched rows change before you approve.</p>
              <div className="row">
                <div className="field">
                  <input
                    type="text"
                    aria-label="Approved by"
                    placeholder="Approved by"
                    value={approver}
                    onChange={(e) => setApprover(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && onExecute()}
                  />
                </div>
                <button className={`send${busy === "execute" ? " busy" : ""}`} onClick={onExecute} disabled={!approver.trim() || !!busy}>
                  <span>{busy === "execute" ? <>Executing<span className="dots" /></> : "Approve & execute"}</span><span>→</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Timeline({ e }) {
  const gen = e.genMs ?? 0, wait = e.waitMs ?? 0, run = e.execMs ?? 0;
  let segs;
  if (e.phase === "pending") {
    segs = [["", 0, 18], ["wait", 18, 82]];
  } else {
    const total = Math.max(gen + wait + run, 1);
    const g = (gen / total) * 100, w = (wait / total) * 100;
    segs = [[e.error ? "bad" : "", 0, Math.max(g, 2)]];
    if (w > 0) segs.push(["wait", g, w]);
    if (run > 0) segs.push([e.error ? "bad" : "", g + w, Math.max(100 - g - w, 2)]);
  }
  return (
    <div className="tl" aria-hidden="true">
      {segs.map(([c, left, width], i) => (
        <i key={i} className={c} style={{ left: `${left}%`, width: `${width}%` }} />
      ))}
    </div>
  );
}

function Ledger({ entries, selected, onSelect, onClear }) {
  return (
    <section className="panel">
      <h2><span className="no">03</span>Ledger<button className="link" onClick={onClear} disabled={!entries.length}>clear</button></h2>
      <div className="key">
        <span><i className="k ok" />generated / executed</span>
        <span><i className="k bad" />refused</span>
        <span><i className="k wait" />awaiting human</span>
      </div>
      <ul className="rows">
        {!entries.length && <li><div className="empty">No requests this session.</div></li>}
        {entries.map((e) => {
          const [label, tone] = statusOf(e);
          const total = (e.genMs ?? 0) + (e.waitMs ?? 0) + (e.execMs ?? 0);
          return (
            <li key={e.id} aria-current={e.id === selected}>
              <button onClick={() => onSelect(e.id)}>
                <div className="meta">
                  <span className="t">{clock(e.at)}</span>
                  <span className="m">{e.mode}</span>
                  <span className="p">{e.question}</span>
                  <span className={`s ${tone}`}>{label}</span>
                  <span className="d">{e.phase === "pending" ? "—" : dur(total)}</span>
                </div>
                <Timeline e={e} />
                <div className="tnote">
                  {e.error
                    ? <span className="bad">{e.error.length > 96 ? e.error.slice(0, 96) + "…" : e.error}</span>
                    : <>
                        {e.rows && <span>{plural(e.rows.length, "row")} returned</span>}
                        {e.phase === "pending" && <span>{plural(e.rowCount, "row")} would change · not applied</span>}
                        {e.phase === "executed" && <span className="good">{plural(e.response.rows_affected, "row")} changed · approved by {e.response.approved_by}</span>}
                        {e.phase === "inserted" && <span className="good">row inserted</span>}
                        {e.waitMs > 0 && <span>human wait {dur(e.waitMs)}</span>}
                      </>}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- app ---------- */

export default function App() {
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState("read");
  const [entries, setEntries] = useState([]);
  const [selected, setSelected] = useState(null);
  const [approver, setApprover] = useState("");
  const [busy, setBusy] = useState(null);
  const [up, setUp] = useState(null);

  useEffect(() => {
    let alive = true;
    const ping = () =>
      fetch(`${API}/health`).then((r) => alive && setUp(r.ok)).catch(() => alive && setUp(false));
    ping();
    const id = setInterval(ping, 10000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const entry = useMemo(() => entries.find((e) => e.id === selected) ?? null, [entries, selected]);
  const patch = (id, p) => setEntries((xs) => xs.map((e) => (e.id === id ? { ...e, ...p } : e)));

  const generate = async () => {
    if (!question.trim() || busy) return;
    const id = crypto.randomUUID();
    const base = { id, at: new Date(), mode, question: question.trim() };
    setBusy("generate");
    try {
      const { data, ms } = await post("/generate", { question, mode });
      const e = { ...base, sql: data.sql, genMs: ms };
      if (data.rows) Object.assign(e, { rows: data.rows, phase: "read" });
      else if (data.status === "inserted") e.phase = "inserted";
      else Object.assign(e, { phase: "pending", hash: data.write_set_hash, rowCount: data.row_count, readyAt: Date.now() });
      setEntries((xs) => [e, ...xs]);
    } catch (err) {
      setEntries((xs) => [{ ...base, genMs: err.ms, error: err.message, offline: err.offline, phase: "error" }, ...xs]);
    } finally {
      setSelected(id);
      setBusy(null);
    }
  };

  const execute = async () => {
    if (!entry || !approver.trim() || busy) return;
    setBusy("execute");
    const waitMs = Date.now() - entry.readyAt;
    try {
      const { data, ms } = await post("/execute", {
        sql: entry.sql,
        write_set_hash: entry.hash,
        approved_by: approver,
      });
      patch(entry.id, { phase: "executed", response: data, waitMs, execMs: ms });
    } catch (err) {
      patch(entry.id, { error: err.message, offline: err.offline, stale: err.status === 409, waitMs, execMs: err.ms, phase: "error" });
    } finally {
      setBusy(null);
    }
  };

  const examples = EXAMPLES[mode];

  return (
    <div className="page">
      <Masthead up={up} />
      <p className="cfg">
        sqlite db/example.db · table users · gemini · ast + regex guard · sha-256 write-set approval
      </p>
      <Figures entries={entries} />

      <div className="cols">
        <section className="panel">
          <h2><span className="no">01</span>Ask</h2>
          <div className="field">
            <div className="toggle" role="group" aria-label="Mode">
              {["read", "write"].map((m) => (
                <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>{m.toUpperCase()}</button>
              ))}
            </div>
            <span className="what">{mode === "read" ? "SELECT, runs now" : "needs approval"}</span>
          </div>
          <textarea
            aria-label="Request"
            placeholder="Describe what you want in plain English"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && generate()}
          />
          <button className={`send${busy === "generate" ? " busy" : ""}`} onClick={generate} disabled={!question.trim() || !!busy}>
            <span>{busy === "generate" ? <>Generating<span className="dots" /></> : "Generate SQL"}</span>
            <span>{busy === "generate" ? "" : "ctrl ↵"}</span>
          </button>

          <p className="sub">Examples</p>
          <ul className="scen">
            {examples.map(([name, text]) => (
              <li key={name}>
                <button onClick={() => setQuestion(text)}>
                  <b>{name}</b><span>{text.length > 34 ? text.slice(0, 34) + "…" : text}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="stack" aria-live="polite">
          <section className="panel">
            <h2><span className="no">02</span>Result</h2>
            {busy === "generate" && (
              <p className="empty" style={{ marginTop: 0 }}>Generating<span className="dots" /></p>
            )}
            <Result entry={entry} busy={busy} approver={approver} setApprover={setApprover} onExecute={execute} />
          </section>

          <Ledger
            entries={entries}
            selected={selected}
            onSelect={setSelected}
            onClear={() => { setEntries([]); setSelected(null); }}
          />
        </div>
      </div>

      <footer>
        <span>The model proposes. Validators and a human decide.</span>
        <span>api {API.replace(/^https?:\/\//, "")}</span>
      </footer>
    </div>
  );
}
