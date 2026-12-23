"use client";

import { useState } from "react";
import { buttonClass, inputClass } from "./ui";

/** A secret shown a single time, with a button to copy it. */
export function CopyOnce({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-5 border-t border-line pt-4">
      <label className="block text-sm font-medium">
        <span className="mb-1.5 block">{label}</span>
        <span className="flex gap-2">
          <input readOnly value={value} className={`${inputClass} font-mono text-sm font-normal`} onFocus={(event) => event.target.select()} />
          <button type="button" className={buttonClass("secondary")} onClick={async () => { await navigator.clipboard.writeText(value); setCopied(true); }}>
            {copied ? "Copied" : "Copy"}
          </button>
        </span>
      </label>
    </div>
  );
}
