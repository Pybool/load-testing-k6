export default function Login() {
  return (
    <main>
      <h1>Login</h1>
      <div style={{ maxWidth: 400 }}>
        <div style={{ marginBottom: "1rem" }}>
          <label>Email<br />
            <input name="email" type="email" placeholder="user@example.com"
              style={{ width: "100%", padding: "0.5rem", marginTop: "0.25rem" }} />
          </label>
        </div>
        <div style={{ marginBottom: "1rem" }}>
          <label>Password<br />
            <input name="password" type="password" placeholder="••••••••"
              style={{ width: "100%", padding: "0.5rem", marginTop: "0.25rem" }} />
          </label>
        </div>
        <button type="button"
          style={{ background: "#0070f3", color: "#fff", padding: "0.6rem 1.5rem", border: "none", cursor: "pointer" }}>
          Sign In
        </button>
      </div>
    </main>
  );
}
