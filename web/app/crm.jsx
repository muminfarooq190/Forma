import { useState, useEffect } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  GripVertical,
  ChevronRight,
} from "lucide-react";
const statuses = [
  "All",
  "Open",
  "Due today",
  "Overdue",
  "Upcoming",
  "Completed",
];
const kinds = ["Note", "Call", "Meeting", "Email", "Task"];
const weights = { Lead: 10, Qualified: 40, Proposal: 70 };
function Filters({ label, value, set, options }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function List({ ctx, view, client, children }) {
  const { data, api, search, stages } = ctx;
  const [status, statusSet] = useState(view === "tasks" ? "Open" : "All"),
    [stage, stageSet] = useState("All"),
    [cursor, pageSet] = useState({}),
    [size, sizeSet] = useState("10"),
    [result, set] = useState(null),
    [error, fail] = useState("");
  const filters = new URLSearchParams({
    view,
    search,
    stage,
    status,
    size,
    ...(client ? { client } : {}),
  }).toString();
  const page = cursor.filters === filters ? cursor.page : 1;
  const url = "crm?" + filters + "&page=" + page;
  useEffect(() => {
    let active = true;
    fail("");
    const timer = setTimeout(
      () =>
        api(url)
          .then((r) => {
            if (active && r) set({ ...r, url });
          })
          .catch((e) => {
            if (active) fail(e.message);
          }),
      search ? 200 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [url, data, api]);
  const ready = result?.url === url;
  function move(step) {
    pageSet({ filters, page: result.page + step });
  }
  return (
    <section className="directory">
      {view === "history" ? (
        <h2>Interaction history</h2>
      ) : (
        <div className="actions">
          <Filters
            label="Deal stage"
            value={stage}
            set={stageSet}
            options={["All", ...stages]}
          />
          <Filters
            label="Follow-up"
            value={status}
            set={statusSet}
            options={statuses}
          />
          <Filters
            label="Per page"
            value={size}
            set={sizeSet}
            options={["10", "25", "50"]}
          />
          {view === "tasks" && <small>Shared queue · dates in UTC</small>}
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !ready ? (
        <p>Loading…</p>
      ) : (
        <>
          {result.rows.map((row) => (
            <div className="entry" key={row.id}>
              {children(row)}
            </div>
          ))}
          {!result.total && (
            <p>
              {view === "history"
                ? "No matching interactions."
                : "No matching records."}
            </p>
          )}
          {result.total > 0 && (
            <footer>
              <small>
                {(result.page - 1) * result.size + 1}–
                {Math.min(result.page * result.size, result.total)} of{" "}
                {result.total}
              </small>
              <button disabled={result.page === 1} onClick={() => move(-1)}>
                Previous
              </button>
              <button
                disabled={result.page * result.size >= result.total}
                onClick={() => move(1)}
              >
                Next
              </button>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
function Interaction({ ctx, row, linked = false }) {
  const { customer, crm, sales, busy, date, day } = ctx;
  const status = row.completed
    ? "Completed"
    : row.due < day()
      ? "Overdue"
      : row.due === day()
        ? "Due today"
        : "Upcoming";
  return (
    <>
      <div className="interaction">
        {linked && (
          <button onClick={() => customer(row.client)}>{row.name}</button>
        )}
        <small>
          {row.kind} · {row.actor} · {new Date(row.created).toLocaleString()}
        </small>
        <div>{row.body}</div>
        {row.due && (
          <span
            className={
              "badge " +
              (row.completed
                ? "Paid"
                : status === "Overdue"
                  ? "Overdue"
                  : "Open")
            }
          >
            {status} · {date(row.due)}
          </span>
        )}
      </div>
      {sales && row.due && (
        <button
          disabled={busy}
          onClick={() =>
            crm({ type: "complete", id: row.id, done: !row.completed })
          }
        >
          <CheckCircle2 size={16} />
          {row.completed ? "Reopen" : "Complete"}
        </button>
      )}
    </>
  );
}
function Composer({ ctx, client }) {
  const [kind, change] = useState("Note");
  const [body, write] = useState("");
  return (
    <section>
      <h2>Log an interaction or schedule a task</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const due = new FormData(e.currentTarget).get("due");
          ctx.crm(
            kind === "Task"
              ? { type: "task", client, body, due }
              : { type: "interaction", client, kind, body },
            () => write(""),
          );
        }}
      >
        <div className="actions">
          <Filters label="Type" value={kind} set={change} options={kinds} />
          {kind === "Task" && (
            <label>
              Due date
              <input name="due" type="date" required defaultValue={ctx.day()} />
            </label>
          )}
        </div>
        <label>
          {kind === "Task" ? "Follow-up details" : "Interaction details"}
          <textarea
            required
            maxLength={2000}
            rows={3}
            value={body}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        <button className="primary" disabled={ctx.busy || !body.trim()}>
          {kind === "Task" ? "Schedule task" : "Save interaction"}
        </button>
      </form>
    </section>
  );
}
function Actions({ ctx, id }) {
  return (
    <div className="actions">
      {ctx.sales && (
        <button onClick={() => ctx.open("deal", { client: id })}>
          New deal
        </button>
      )}
      {ctx.finance && (
        <button onClick={() => ctx.open("invoice", { client: id })}>
          Invoice
        </button>
      )}
    </div>
  );
}
export function Customers({ ctx, selected }) {
  const { data, customer, Customer, money, invoices, sum, open, sales, date } =
    ctx;
  const c = data.clients.find((c) => c.id === selected);
  if (!c)
    return (
      <List ctx={ctx} view="customers">
        {(row) => (
          <>
            <button className="nameBtn" onClick={() => customer(row.id)}>
              <Customer c={row} />
              <ChevronRight size={15} />
            </button>
            <span>
              {row.contact}
              <small>{row.email}</small>
            </span>
            <span>
              {money(
                sum(
                  ctx.reported.filter((v) => v.client === row.id),
                  "balance",
                ),
                ctx.currency,
              )}{" "}
              due
              <small>
                {row.next ? "Next task · " + date(row.next) : "No open tasks"}
              </small>
            </span>
            <Actions ctx={ctx} id={row.id} />
          </>
        )}
      </List>
    );
  const bills = invoices.filter((i) => i.client === c.id),
    selectedBills = bills.filter((v) => v.currency === ctx.currency),
    deals = data.deals.filter((d) => d.client === c.id);
  return (
    <div className="profile">
      <section>
        <header>
          <button onClick={() => customer(null)}>
            <ArrowLeft size={16} />
            All customers
          </button>
          <Actions ctx={ctx} id={c.id} />
        </header>
        <h2>
          <Customer c={c} />
        </h2>
        <p>
          {c.contact} · {c.email}
        </p>
        <div className="facts">
          {[
            [
              "Open pipeline",
              sum(
                deals.filter((d) => weights[d.stage]),
                "amount",
              ),
            ],
            ["Net invoiced", sum(selectedBills, "net")],
            ["Collected", sum(selectedBills, "paid")],
            ["Outstanding", sum(selectedBills, "balance")],
          ].map(([k, n]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>
                {money(n, k === "Open pipeline" ? "USD" : ctx.currency)}
              </strong>
            </div>
          ))}
        </div>
      </section>
      <div className="profileGrid">
        <div>
          {sales && <Composer ctx={ctx} client={c.id} />}
          <List ctx={ctx} view="history" client={c.id}>
            {(row) => <Interaction ctx={ctx} row={row} />}
          </List>
        </div>
        <div>
          <section>
            <h2>Deals · {deals.length}</h2>
            {deals.map((d) => (
              <div className="entry" key={d.id}>
                <span>
                  {d.title}
                  <small>
                    {d.stage}
                    {d.expected_close ? " · " + date(d.expected_close) : ""}
                  </small>
                </span>
                <b>{money(d.amount)}</b>
              </div>
            ))}
          </section>
          <section>
            <h2>Invoices · {bills.length}</h2>
            {bills.map((b) => (
              <div className="entry" key={b.id}>
                <button onClick={() => open("Invoice", b)}>
                  INV-{b.number}
                </button>
                <span>
                  {money(b.total, b.currency)}
                  <small>
                    {b.status} · {money(b.balance, b.currency)} due
                  </small>
                </span>
              </div>
            ))}
          </section>
          <section>
            <h2>Payments</h2>
            {data.payments
              .filter((p) => bills.some((b) => b.id === p.invoice))
              .map((p) => (
                <div key={p.id} className="entry">
                  {date(p.created)}
                  <button
                    onClick={() =>
                      open(
                        "Invoice",
                        bills.find((b) => b.id === p.invoice),
                      )
                    }
                  >
                    INV-{bills.find((b) => b.id === p.invoice).number}
                  </button>
                  {money(
                    p.amount,
                    bills.find((b) => b.id === p.invoice).currency,
                  )}
                </div>
              ))}
          </section>
        </div>
      </div>
    </div>
  );
}
export function Tasks({ ctx }) {
  return (
    <div className="profile">
      <section>
        <header>
          <h2>
            <CalendarClock size={18} /> {ctx.data.reminders} due today or
            overdue
          </h2>
          {ctx.sales && (
            <button onClick={() => ctx.customer(null)}>
              Schedule from a customer
            </button>
          )}
        </header>
      </section>
      <List ctx={ctx} view="tasks">
        {(row) => <Interaction ctx={ctx} row={row} linked />}
      </List>
    </div>
  );
}
export function Board({ ctx }) {
  const {
    data,
    invoices,
    client,
    customer,
    Customer,
    sales,
    finance,
    open,
    mutate,
    crm,
    stages,
    colors,
    matches,
    busy,
    money,
    sum,
    day,
  } = ctx;
  const [target, over] = useState(""),
    [period, choose] = useState("All dates");
  const deals = data.deals.filter((d) =>
    matches(d.title, client(d.client).name),
  );
  const active = deals.filter((d) => weights[d.stage]);
  const forecast = active.filter(
    (d) =>
      period === "All dates" ||
      (period === "Unscheduled"
        ? !d.expected_close
        : d.expected_close &&
          d.expected_close >= day() &&
          d.expected_close <= day(period === "Next 30 days" ? 30 : 90)),
  );
  const weighted = forecast.reduce(
    (n, d) => n + Math.round((d.amount * weights[d.stage]) / 100),
    0,
  );
  function change(d, stage) {
    if (
      sales &&
      !busy &&
      d &&
      d.stage !== stage &&
      !invoices.some((i) => i.deal === d.id)
    )
      mutate({ type: "stage", id: d.id, previous: d.stage, stage });
  }
  return (
    <>
      <section className="forecast">
        <div className="facts">
          <div>
            <small>Open value in period</small>
            <strong>{money(sum(forecast, "amount"))}</strong>
          </div>
          <div>
            <small>Weighted forecast</small>
            <strong>{money(weighted)}</strong>
          </div>
          <div>
            <small>Open deals in period</small>
            <strong>{forecast.length}</strong>
          </div>
          <Filters
            label="Expected close"
            value={period}
            set={choose}
            options={[
              "All dates",
              "Next 30 days",
              "Next 90 days",
              "Unscheduled",
            ]}
          />
        </div>
        <small>
          Estimated win rates · Lead 10% · Qualified 40% · Proposal 70%. The
          board shows all dates.
        </small>
      </section>
      <div className="board">
        {stages.map((s, i) => {
          const group = deals.filter((d) => d.stage === s);
          return (
            <div
              key={s}
              className={"lane " + (target === s ? "drop" : "")}
              onDragOver={(e) => {
                if (
                  sales &&
                  e.dataTransfer.types.includes("application/x-forma-deal")
                ) {
                  e.preventDefault();
                  over(s);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) over("");
              }}
              onDrop={(e) => {
                e.preventDefault();
                over("");
                change(
                  deals.find(
                    (d) =>
                      d.id ===
                      e.dataTransfer.getData("application/x-forma-deal"),
                  ),
                  s,
                );
              }}
            >
              <h2>
                <i style={{ background: colors[i] }} />
                {s} · {group.length}
              </h2>
              <p>{money(sum(group, "amount"))}</p>
              {group.map((d) => {
                const bill = invoices.find((v) => v.deal === d.id),
                  editable = sales && !busy && !bill;
                return (
                  <section
                    key={d.id}
                    draggable={editable}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/x-forma-deal", d.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => over("")}
                  >
                    <header>
                      <button
                        className="nameBtn"
                        onClick={() => customer(d.client)}
                      >
                        <Customer c={client(d.client)} />
                      </button>
                      {editable && <GripVertical size={16} />}
                    </header>
                    <p>{d.title}</p>
                    <strong>{money(d.amount)}</strong>
                    <select
                      aria-label={"Stage for " + d.title}
                      disabled={!editable}
                      value={s}
                      onChange={(e) => change(d, e.target.value)}
                    >
                      {stages.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                    {weights[s] && (
                      <label>
                        Expected close
                        <input
                          type="date"
                          aria-label={"Close date for " + d.title}
                          disabled={!editable}
                          defaultValue={d.expected_close || ""}
                          key={d.expected_close || "none"}
                          onBlur={(e) => {
                            const date = e.target.value || null;
                            if (date !== d.expected_close) {
                              e.target.value = d.expected_close || "";
                              crm({ type: "schedule", id: d.id, date });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                        />
                      </label>
                    )}
                    {bill ? (
                      <button onClick={() => open("Invoice", bill)}>
                        View invoice
                      </button>
                    ) : (
                      s === "Won" &&
                      finance && (
                        <button onClick={() => open("invoice", d)}>
                          Create invoice
                        </button>
                      )
                    )}
                  </section>
                );
              })}
            </div>
          );
        })}
      </div>
    </>
  );
}
