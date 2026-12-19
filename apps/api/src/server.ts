
import Fastify from "fastify";
import cors from "@fastify/cors";
import dotenv from "dotenv";

dotenv.config();

const app = Fastify({
  logger: {
    name: "NightWatch API",
  },
});

// Enable frontend communication
async function startServer() {
  await app.register(cors, {
    origin: "http://localhost:5173",
  });
  // API welcome route
  app.get("/", async () => {
    return {
      name: "NightWatch API",
      message: "Welcome to NightWatch. Your API is running!",
      status: "operational",
      endpoints: {
        health: "/health",
        system: "/api/system",
        repositories: "/api/repositories",
      },
    };
  });

  // 1. Health endpoint
  app.get("/health", async () => {
    return {
      status: "healthy",
      service: "NightWatch API",
      timestamp: new Date().toISOString(),
    };
  });

  // 2. System information endpoint
  app.get("/api/system", async () => {
    return {
      name: "NightWatch",
      version: "1.0.0",
      environment: process.env.NODE_ENV ?? "development",
      status: "operational",
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      integrations: {
        github: "not_configured",
        sonarQube: "not_configured",
        tirion: "not_configured",
        omega: "not_configured",
        database: "not_configured",
      },
      timestamp: new Date().toISOString(),
    };
  });

  // 3. Repository endpoint
  app.get("/api/repositories", async () => {
    return {
      total: 0,
      repositories: [],
      message: "No repositories connected yet.",
    };
  });

  try {
    await app.listen({
      port: 3000,
      host: "0.0.0.0",
    });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

startServer();
