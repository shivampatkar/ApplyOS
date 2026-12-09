import "@fontsource-variable/inter/index.css";
import "./globals.css";

export const metadata = { title: "ApplyOS · Job tracker" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
          try {
            const theme = localStorage.getItem("applyos-theme");
            if (theme === "dark" || theme === "light") {
              document.documentElement.style.colorScheme = theme;
            }
          } catch {}
        `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
