import { DemoButtons } from "@/components/demo-buttons";
import { Panel } from "@/components/ui";
import { env } from "@/server/env";

const points = [
  ["Each store is sealed off", "Stores share one app, but the database itself refuses to show one store another store's data."],
  ["Refunds need a second look", "Support asks, a manager decides. The same money can't go back twice."],
  ["Every change is on record", "See who changed what, and what it was before. Entries can't be edited."],
];

export default function HomePage() {
  const demo = Boolean(env().DEMO_PASSWORD);
  return (
    <div className="grid gap-12 lg:grid-cols-[1fr_26rem] lg:gap-16">
      <div>
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Run every store from one place</h1>
        <p className="mt-5 max-w-prose text-lg text-muted">
          Orders, customers, refunds and staff for each of your stores, with the right access for each person.
        </p>
        <dl className="mt-10 max-w-prose divide-y divide-line border-y border-line">
          {points.map(([title, body]) => (
            <div key={title} className="py-4">
              <dt className="font-semibold">{title}</dt>
              <dd className="mt-1 text-muted">{body}</dd>
            </div>
          ))}
        </dl>
      </div>
      {demo && (
        <Panel title="Try the live demo" className="self-start">
          <div className="p-5">
            <DemoButtons />
            <p className="mt-5 border-t border-line pt-4 text-sm text-muted">
              No sign-up. The demo is shared and resets every day, so don&apos;t enter anything private.
            </p>
          </div>
        </Panel>
      )}
    </div>
  );
}
