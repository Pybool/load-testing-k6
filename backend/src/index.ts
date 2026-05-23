import express from "express";
import cors from "cors";
import { healthRouter } from "./routes/health";
import { productsRouter } from "./routes/products";
import { authRouter } from "./routes/auth";
import { usersRouter } from "./routes/users";
import { requestLogger } from "./middleware/logger";

const app = express();
const PORT = process.env.PORT ?? 4000;

app.use(cors());
app.use(express.json());
app.use(requestLogger);

app.use("/api/health", healthRouter);
app.use("/api/products", productsRouter);
app.use("/api/auth", authRouter);
app.use("/api/users", usersRouter);

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});

export default app;
