import { NextResponse } from "next/server";

const products = Array.from({ length: 50 }, (_, i) => ({
  id: i + 1,
  name: `Product ${i + 1}`,
  price: parseFloat(((i + 1) * 9.99).toFixed(2)),
  category: ["electronics", "clothing", "books"][i % 3],
  inStock: i % 5 !== 0,
}));

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get("page") ?? "1");
  const limit = parseInt(searchParams.get("limit") ?? "10");
  const start = (page - 1) * limit;

  return NextResponse.json({
    data: products.slice(start, start + limit),
    total: products.length,
    page,
    limit,
  });
}
