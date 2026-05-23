import { Router, Request, Response } from "express";

const router = Router();

const users = Array.from({ length: 50 }, (_, i) => ({
  id: i + 1,
  name: `User ${i + 1}`,
  email: `user${i + 1}@example.com`,
  role: i === 0 ? "admin" : "user",
  createdAt: new Date(Date.now() - i * 86400000).toISOString(),
}));

// GET /api/users
router.get("/", (_req: Request, res: Response) => {
  res.json({ data: users, total: users.length });
});

// GET /api/users/:id
router.get("/:id", (req: Request, res: Response) => {
  const user = users.find((u) => u.id === parseInt(req.params.id));
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json(user);
});

export { router as usersRouter };
