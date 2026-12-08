import { useState } from "react";
import { Copy, UserPlus } from "lucide-react";
const permissions = {
  Viewer: "View customers, deals, invoices and payments.",
  Sales:
    "View all records, create customers and deals, and change deal stages.",
  Finance: "View all records, issue invoices and record payments.",
};
function Roles() {
  return Object.keys(permissions).map((role) => (
    <option key={role}>{role}</option>
  ));
}
export function Team({ data, send, busy, matches }) {
  const [role, setRole] = useState("Viewer"),
    [invite, setInvite] = useState(null),
    [copied, copy] = useState(false);
  async function create(e) {
    e.preventDefault();
    const email = new FormData(e.currentTarget).get("email");
    setInvite(null);
    copy(false);
    send({ type: "invite", email, role }, (r) =>
      setInvite({ email, link: location.origin + "/#join=" + r.code }),
    );
  }
  function remove(m, type) {
    if (
      window.confirm(
        (type === "remove"
          ? "Remove access and end all sessions for "
          : "Revoke the invitation for ") +
          m.email +
          "?",
      )
    )
      send({ type, id: m.id }, () => setInvite(null));
  }
  return (
    <div className="team">
      <section>
        <h2>Invite a teammate</h2>
        <p>
          Share the private link directly with the recipient. It expires in 48
          hours. Creating a new link for the same email replaces the previous
          one.
        </p>
        <form onSubmit={create}>
          <label>
            Work email
            <input
              name="email"
              type="email"
              required
              placeholder="name@company.com"
            />
          </label>
          <label>
            Access
            <select
              name="role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <Roles />
            </select>
          </label>
          <button className="primary" disabled={busy}>
            <UserPlus size={16} />
            Create invite link
          </button>
        </form>
        <p>{permissions[role]}</p>
        {invite && (
          <div className="share">
            <label>
              Private link for {invite.email}
              <input
                readOnly
                value={invite.link}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(invite.link);
                  copy(true);
                } catch {
                  window.prompt("Copy this private link", invite.link);
                }
              }}
            >
              <Copy size={16} />
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        )}
      </section>
      <section>
        <h2>Members · {data.members.length}</h2>
        {data.members
          .filter((m) => matches(m.email, m.role))
          .map((m) => (
            <div className="entry" key={m.id}>
              <b>{m.email}</b>
              {m.role === "Owner" ? (
                <span className="badge">Owner</span>
              ) : (
                <div className="actions">
                  <select
                    aria-label={"Role for " + m.email}
                    disabled={busy}
                    value={m.role}
                    onChange={(e) =>
                      send({ type: "role", id: m.id, role: e.target.value })
                    }
                  >
                    <Roles />
                  </select>
                  <button disabled={busy} onClick={() => remove(m, "remove")}>
                    Remove
                  </button>
                </div>
              )}
            </div>
          ))}
      </section>
      <section>
        <h2>Pending invitations · {data.invites.length}</h2>
        {!data.invites.length && <p>No pending invitations.</p>}
        {data.invites
          .filter((m) => matches(m.email, m.role))
          .map((m) => (
            <div className="entry" key={m.id}>
              <span>
                {m.email}
                <small>Expires {new Date(m.expires).toLocaleString()}</small>
              </span>
              <span>{m.role}</span>
              <button disabled={busy} onClick={() => remove(m, "revoke")}>
                Revoke
              </button>
            </div>
          ))}
      </section>
    </div>
  );
}
export function Activity({ data, matches }) {
  const rows = data.activity.filter((a) =>
    matches(a.event, a.actor, a.detail, a.subject),
  );
  return (
    <section>
      <h2>Workspace activity</h2>
      <p>The latest 100 changes. Times are shown in your local time zone.</p>
      {!rows.length && <p>No matching changes.</p>}
      {rows.map((a) => (
        <div className="entry" key={a.seq}>
          <span>
            <b>{a.event}</b>
            <small>{a.detail}</small>
          </span>
          <span>
            {a.actor}
            <small>{new Date(a.created).toLocaleString()}</small>
          </span>
          <details>
            <summary>Record ID</summary>
            {a.subject}
          </details>
        </div>
      ))}
    </section>
  );
}
