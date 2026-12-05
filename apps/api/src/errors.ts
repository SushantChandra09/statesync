import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError, type ZodTypeAny, type z } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (entity: string) => new HttpError(404, "NOT_FOUND", `${entity} not found`);

export const validate = <S extends ZodTypeAny>(schema: S, input: unknown): z.output<S> => schema.parse(input);

export const route =
  (handler: (request: Request, response: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (request, response, next) => {
    handler(request, response, next).catch(next);
  };

export const errorHandler: ErrorRequestHandler = (error: unknown, request, response, _next) => {
  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
    response.status(400).json({ error: { code: "VALIDATION_FAILED", message: "The request is invalid", details } });
    return;
  }
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
    return;
  }
  if (typeof error === "object" && error && "code" in error && error.code === "P2002") {
    response.status(409).json({ error: { code: "ALREADY_EXISTS", message: "This record already exists" } });
    return;
  }
  const parserStatus = typeof error === "object" && error && "status" in error ? Number(error.status) : 500;
  if (parserStatus >= 400 && parserStatus < 500) {
    response.status(parserStatus).json({ error: { code: "BAD_REQUEST", message: "The request body could not be processed" } });
    return;
  }
  request.log?.error(error);
  response.status(500).json({ error: { code: "INTERNAL", message: "Something went wrong" } });
};
