import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = { title: "System health · Sentinel AI" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
