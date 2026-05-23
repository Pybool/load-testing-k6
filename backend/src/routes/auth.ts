import { Router, Request, Response } from "express";

const router = Router();

// In-memory user store for demo
const users: { email: string; password: string }[] = [
  { email: "eko@example.com", password: "eko-password123" },
  { email: "admin@example.com", password: "admin123" },
];

router.post("/login", (req: Request, res: Response) => {
  const { email, password } = req.body as { email?: string; password?: string };

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password required" });
  }

  const user = users.find((u) => u.email === email && u.password === password);
  if (!user) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  const token = Buffer.from(`${email}:${Date.now()}`).toString("base64");
  res.json({ token, user: { email, role: "user" } });
});

// POST /api/auth/register
router.post("/register", (req: Request, res: Response) => {
  const { email, password } = req.body as { email?: string; password?: string };

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password required" });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }

  if (users.find((u) => u.email === email)) {
    return res.status(409).json({ error: "Email already registered" });
  }

  users.push({ email, password });
  res.status(201).json({ message: "User registered successfully" });
});

export { router as authRouter };
