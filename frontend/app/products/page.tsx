export default function Products() {
  const products = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    name: `Product ${i + 1}`,
    price: ((i + 1) * 9.99).toFixed(2),
  }));

  return (
    <main>
      <h1>Products</h1>
      <ul style={{ listStyle: "none", padding: 0 }}>
        {products.map((p) => (
          <li key={p.id} style={{ borderBottom: "1px solid #eee", padding: "0.75rem 0" }}>
            <strong>{p.name}</strong> — ${p.price}
          </li>
        ))}
      </ul>
    </main>
  );
}
