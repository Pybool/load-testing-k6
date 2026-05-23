import { Router, Request, Response } from "express";
import { products } from "../data/products";

const router = Router();

// GET /api/products?page=1&limit=10&category=electronics
router.get("/", (req: Request, res: Response) => {
  const page = parseInt((req.query.page as string) ?? "1");
  const limit = parseInt((req.query.limit as string) ?? "10");
  const category = req.query.category as string | undefined;

  let filtered = category ? products.filter((p) => p.category === category) : products;
  const start = (page - 1) * limit;

  res.json({
    data: filtered.slice(start, start + limit),
    total: filtered.length,
    page,
    limit,
    pages: Math.ceil(filtered.length / limit),
  });
});

// GET /api/products/:id
router.get("/:id", (req: Request, res: Response) => {
  const product = products.find((p) => p.id === parseInt(req.params.id));
  if (!product) return res.status(404).json({ error: "Product not found" });
  res.json(product);
});

// POST /api/products
router.post("/", (req: Request, res: Response) => {
  const { name, price, category } = req.body as { name?: string; price?: number; category?: string };
  if (!name || !price || !category) {
    return res.status(400).json({ error: "name, price, and category are required" });
  }
  const newProduct = { id: products.length + 1, name, price, category, inStock: true };
  products.push(newProduct);
  res.status(201).json(newProduct);
});

export { router as productsRouter };
