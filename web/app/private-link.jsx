import { useState } from "react";
import { Copy } from "lucide-react";

export function PrivateLink({ label, link }) {
  const [copied, copy] = useState(false);
  return (
    <div className="share">
      <label>
        {label}
        <input readOnly value={link} onFocus={(e) => e.target.select()} />
      </label>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            copy(true);
          } catch {
            window.prompt("Copy this private link", link);
          }
        }}
      >
        <Copy size={16} />
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
