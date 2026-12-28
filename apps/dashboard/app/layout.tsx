import "@fontsource-variable/inter";
import "./globals.css";
import "@sentinel/ui/tokens.css";
export const metadata = { title: "Sentinel AI · Detect. Investigate. Defend." };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("sentinel-theme")==="light")document.documentElement.dataset.theme="light"}catch{}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
