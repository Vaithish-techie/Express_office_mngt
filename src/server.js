import express from "express";
import { config } from "dotenv";
import { connectDB, disconnectDB } from "./config/db.js";
import { PrismaClient } from "@prisma/client";

config();
connectDB();

const app = express();
const prisma = new PrismaClient();
const PORT = 5001;
app.get("/company", async (_, res) => {
  const comp = await prisma.company.findFirst({
    where: { legalName: "Acme Corporation" },
  });
  res.json(comp);
});
app.listen(PORT, () => {
  console.log(`Server running in PORT ${PORT}`);
});

//Handle unhandled Rejections in process
process.on("unhandledRejection", (err) => {
  console.error("Unhandled Rejection:", err);
  server.close(async () => {
    await disconnectDB();
    process.exit(1);
  });
});

//Handle uncaught exceptions
process.on("uncaughtException", async (err) => {
  console.error("Uncaught Exception:", err);
  await disconnectDB();
  process.exit(1);
});

//Graceful shutdown while app is stuck
process.on("SIGTERM", async () => {
  console.log("SIGTERM received, shutting down gracefully");
  server.close(async () => {
    await disconnectDB();
    process.exit(0);
  });
});
