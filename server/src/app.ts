import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import type { DatabaseSync } from "node:sqlite";
import { HttpError } from "./errors.ts";
import { registerAccountRoutes } from "./routes/account.routes.ts";
import { registerManagerRoutes } from "./routes/manager.routes.ts";
import { registerWorklistRoutes } from "./routes/worklist.routes.ts";

/** Creates the HTTP application and registers its route modules. */
export function buildApp(db: DatabaseSync): FastifyInstance {
  const app = Fastify({
    logger: process.env.LOG_LEVEL ? { level: process.env.LOG_LEVEL } : false,
  });

  app.decorate("db", db);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.code });
    }

    app.log.error(error);
    return reply.code(500).send({ error: "internal_error" });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.code(404).send({ error: "not_found" }),
  );

  app.register(registerManagerRoutes);
  app.register(registerAccountRoutes);
  app.register(registerWorklistRoutes);

  return app;
}
