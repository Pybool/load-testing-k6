export default function Dashboard() {
  return (
    <main>
      <h1>Dashboard</h1>
      <p>Protected area. Targeted in authenticated user scenarios.</p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "1rem", marginTop: "2rem" }}>
        {["Total Users", "Active Sessions", "Requests/min"].map((label, i) => (
          <div key={i} style={{ border: "1px solid #ddd", padding: "1rem", borderRadius: 8 }}>
            <h3>{label}</h3>
            <p style={{ fontSize: "2rem", fontWeight: "bold" }}>{(i + 1) * 124}</p>
          </div>
        ))}
      </div>
    </main>
  );
}
