export const metadata = { title: "Perf Test App" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", maxWidth: 900, margin: "0 auto", padding: "2rem" }}>
        <header style={{ borderBottom: "1px solid #eee", paddingBottom: "1rem", marginBottom: "2rem" }}>
          <nav style={{ display: "flex", gap: "1.5rem" }}>
            <a href="/">Home</a>
            <a href="/products">Products</a>
            <a href="/dashboard">Dashboard</a>
            <a href="/login">Login</a>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
