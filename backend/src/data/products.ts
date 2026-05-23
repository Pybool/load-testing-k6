export interface Product {
  id: number;
  name: string;
  price: number;
  category: string;
  inStock: boolean;
}

export const products: Product[] = Array.from({ length: 100 }, (_, i) => ({
  id: i + 1,
  name: `Product ${i + 1}`,
  price: parseFloat(((i + 1) * 9.99).toFixed(2)),
  category: ["electronics", "clothing", "books", "sports", "home"][i % 5],
  inStock: i % 5 !== 0,
}));
