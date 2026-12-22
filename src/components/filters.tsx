import { cn } from "@/lib/cn";
import { buttonClass, inputClass } from "./ui";

/** Search and filter as a plain GET form, so results have an address that can be shared. */
export function Filters({ q, placeholder, select }: { q?: string; placeholder?: string; select?: { name: string; label: string; value?: string; options: [string, string][] } }) {
  return (
    <form className="flex flex-wrap gap-2 border-b border-line p-4" role="search">
      {placeholder && (
        <input type="search" name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} className={cn(inputClass, "w-auto min-w-56 flex-1")} />
      )}
      {select && (
        <select name={select.name} defaultValue={select.value ?? ""} aria-label={select.label} className={cn(inputClass, "w-auto")}>
          <option value="">{select.label}</option>
          {select.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      )}
      <button type="submit" className={buttonClass("secondary")}>{placeholder ? "Search" : "Filter"}</button>
    </form>
  );
}
