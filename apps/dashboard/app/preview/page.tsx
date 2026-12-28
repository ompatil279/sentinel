import Link from "next/link";
import {
  Navigation,
  Card,
  Badge,
  Table,
  DetailDialog,
  Trend,
} from "@sentinel/ui";
export const metadata = { title: "Component preview · Sentinel AI" };
const events = [
  4, 6, 8, 5, 4, 6, 4, 5, 10, 14, 13, 17, 21, 26, 31, 24, 22, 18, 16, 24, 15,
  12, 8, 5,
];
const rows = [
  ["After-hours sign-in", "Critical"],
  ["Role change", "High"],
  ["Delayed heartbeat", "Medium"],
  ["New device", "Low"],
] as const;
export default function Preview() {
  return (
    <>
      <Navigation>
        <Link href="/health">System health</Link>
      </Navigation>
      <main className="wrap">
        <div className="label mb-3" style={{ color: "var(--cyan)" }}>
          Design system
        </div>
        <h1>Component preview</h1>
        <div className="mt-2 text-sm">Synthetic data · NovaTech Industries</div>
        <div className="grid md:grid-cols-2 gap-x-6">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-xl!">Event volume</h2>
              <DetailDialog
                title="Event volume"
                trigger="View data"
                description="Hourly event totals · UTC · Synthetic"
              >
                <Table label="Hourly totals">
                  <thead>
                    <tr>
                      <th>Hour</th>
                      <th>Events</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((n, i) => (
                      <tr key={i}>
                        <td>{String(i).padStart(2, "0")}:00</td>
                        <td>{n}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </DetailDialog>
            </div>
            <div className="my-5">
              <strong className="text-4xl">
                {events.reduce((a, b) => a + b, 0)}
              </strong>{" "}
              events
            </div>
            <Trend values={events} label="Hourly events from midnight UTC" />
            <div className="flex justify-between text-xs mt-3">
              <span>00:00</span>
              <span>12:00</span>
              <span>23:00 UTC</span>
            </div>
          </Card>
          <Card>
            <h2 className="text-xl!">Alert severity</h2>
            <Table label="Example alerts">
              <thead>
                <tr>
                  <th>Detection</th>
                  <th>Severity</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([name, level]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td>
                      <Badge level={level} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>
      </main>
    </>
  );
}
