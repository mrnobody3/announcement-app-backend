import {
  extendZodWithOpenApi,
  OpenApiGeneratorV3,
  OpenAPIRegistry,
} from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

import {
  loginSchema,
  refreshSchema,
  registerSchema,
} from "./validators/auth.validator.ts";
import {
  announcementIdSchema,
  CATEGORIES,
  createAnnouncementSchema,
  listAnnouncementsQuerySchema,
  updateAnnouncementSchema,
} from "./validators/announcements.validator.ts";

extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
});

// ---------- Request schemas (reused from validators) ----------
const RegisterRequest = registry.register("RegisterRequest", registerSchema);
const LoginRequest = registry.register("LoginRequest", loginSchema);
const RefreshRequest = registry.register("RefreshRequest", refreshSchema);
const CreateAnnouncementRequest = registry.register(
  "CreateAnnouncementRequest",
  createAnnouncementSchema,
);
const UpdateAnnouncementRequest = registry.register(
  "UpdateAnnouncementRequest",
  updateAnnouncementSchema,
);

// ---------- Response schemas ----------
const ErrorResponse = registry.register(
  "ErrorResponse",
  z.object({ error: z.string() }).openapi({ example: { error: "Access denied" } }),
);

const ValidationErrorResponse = registry.register(
  "ValidationErrorResponse",
  z
    .object({
      error: z.string(),
      details: z.record(
        z.string(),
        z.array(z.object({ path: z.string(), message: z.string() })),
      ),
    })
    .openapi({
      example: {
        error: "Validation failed",
        details: { body: [{ path: "title", message: "Too small" }] },
      },
    }),
);

const AuthUser = registry.register(
  "AuthUser",
  z.object({
    id: z.number().int().openapi({ example: 1 }),
    username: z.string().openapi({ example: "john_doe" }),
    email: z.string().openapi({ example: "john@example.com" }),
    name: z.string().openapi({ example: "John Doe" }),
  }),
);

const CurrentUser = registry.register(
  "CurrentUser",
  AuthUser.extend({
    createdAt: z.string().openapi({ format: "date-time" }),
  }),
);

const TokenPair = registry.register(
  "TokenPair",
  z.object({
    accessToken: z.string().openapi({ description: "JWT, valid for 15 minutes" }),
    refreshToken: z.string().openapi({ description: "JWT, valid for 7 days" }),
  }),
);

const AuthResponse = registry.register(
  "AuthResponse",
  TokenPair.extend({ user: AuthUser }),
);

const Author = registry.register("Author", AuthUser);

const Announcement = registry.register(
  "Announcement",
  z.object({
    id: z.number().int().openapi({ example: 1 }),
    title: z.string().openapi({ example: "Selling a bicycle" }),
    description: z.string().openapi({ example: "Almost new, used twice." }),
    price: z.number().openapi({ example: 150 }),
    category: z.enum(CATEGORIES),
    imageUrl: z.string().nullable().openapi({
      example: "https://res.cloudinary.com/demo/image/upload/v1/announcements/abc123.jpg",
    }),
    userId: z.number().int().openapi({ example: 1 }),
    createdAt: z.string().openapi({ format: "date-time" }),
    updatedAt: z.string().openapi({ format: "date-time" }),
    user: Author,
  }),
);

const AnnouncementList = registry.register(
  "AnnouncementList",
  z.object({
    data: z.array(Announcement),
    pagination: z.object({
      total: z.number().int().openapi({ example: 23 }),
      page: z.number().int().openapi({ example: 2 }),
      totalPages: z.number().int().openapi({ example: 3 }),
      perPage: z.number().int().openapi({ example: 10 }),
    }),
  }),
);

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const jsonBody = <T extends z.ZodType>(schema: T) => ({
  required: true,
  content: { "application/json": { schema } },
});
const imageField = z.string().openapi({
  type: "string",
  format: "binary",
  description: "Optional photo (jpeg, png, webp, gif; max 5 MB), uploaded to Cloudinary",
});
const announcementBody = (schema: z.ZodObject, required: boolean) => ({
  required,
  content: {
    "multipart/form-data": { schema: schema.extend({ image: imageField.optional() }) },
    "application/json": { schema },
  },
});
const validationError = json(ValidationErrorResponse, "Validation failed");
const unauthorized = json(ErrorResponse, "Missing, invalid or expired token");
const notFound = json(ErrorResponse, "Announcement not found");
const forbidden = json(ErrorResponse, "Access denied (not the owner)");
const secured = [{ bearerAuth: [] }];
const tooManyRequests = json(
  ErrorResponse,
  "Rate limit: max 10 requests per IP per 15 minutes on /auth routes",
);

registry.registerPath({
  method: "post",
  path: "/auth/register",
  tags: ["Auth"],
  summary: "Register a new user",
  request: { body: jsonBody(RegisterRequest) },
  responses: {
    429: tooManyRequests,
    201: json(AuthResponse, "User created, tokens issued"),
    400: validationError,
    409: json(ErrorResponse, "Username or email already taken"),
  },
});

registry.registerPath({
  method: "post",
  path: "/auth/login",
  tags: ["Auth"],
  summary: "Log in with username and password",
  request: { body: jsonBody(LoginRequest) },
  responses: {
    429: tooManyRequests,
    200: json(AuthResponse, "Logged in, new tokens issued"),
    400: validationError,
    401: json(ErrorResponse, "Invalid credentials"),
  },
});

registry.registerPath({
  method: "post",
  path: "/auth/refresh",
  tags: ["Auth"],
  summary: "Exchange a refresh token for a new token pair (token rotation)",
  request: { body: jsonBody(RefreshRequest) },
  responses: {
    429: tooManyRequests,
    200: json(TokenPair, "New token pair"),
    400: validationError,
    401: json(ErrorResponse, "Refresh token invalid, expired or revoked"),
  },
});

registry.registerPath({
  method: "post",
  path: "/auth/logout",
  tags: ["Auth"],
  summary: "Log out (revoke all refresh tokens of the current user)",
  security: secured,
  responses: {
    429: tooManyRequests,
    204: { description: "Logged out" },
    401: unauthorized,
  },
});

registry.registerPath({
  method: "get",
  path: "/auth/me",
  tags: ["Auth"],
  summary: "Get the current user",
  security: secured,
  responses: {
    429: tooManyRequests,
    200: json(CurrentUser, "Current user"),
    401: unauthorized,
  },
});

registry.registerPath({
  method: "get",
  path: "/announcements",
  tags: ["Announcements"],
  summary: "List announcements (search, sort, pagination: 10 per page)",
  request: { query: listAnnouncementsQuerySchema },
  responses: {
    200: json(AnnouncementList, "Paginated list of announcements"),
    400: validationError,
  },
});

registry.registerPath({
  method: "get",
  path: "/announcements/{id}",
  tags: ["Announcements"],
  summary: "Get an announcement by id",
  request: { params: announcementIdSchema },
  responses: {
    200: json(Announcement, "Announcement"),
    400: validationError,
    404: notFound,
  },
});

registry.registerPath({
  method: "post",
  path: "/announcements",
  tags: ["Announcements"],
  summary: "Create an announcement (author is taken from the token)",
  security: secured,
  request: { body: announcementBody(CreateAnnouncementRequest, true) },
  responses: {
    201: json(Announcement, "Announcement created"),
    400: validationError,
    401: unauthorized,
  },
});

registry.registerPath({
  method: "patch",
  path: "/announcements/{id}",
  tags: ["Announcements"],
  summary: "Partially update your own announcement (at least one field or an image)",
  security: secured,
  request: {
    params: announcementIdSchema,
    body: announcementBody(UpdateAnnouncementRequest, false),
  },
  responses: {
    200: json(Announcement, "Announcement updated"),
    400: validationError,
    401: unauthorized,
    403: forbidden,
    404: notFound,
  },
});

registry.registerPath({
  method: "delete",
  path: "/announcements/{id}",
  tags: ["Announcements"],
  summary: "Delete your own announcement",
  security: secured,
  request: { params: announcementIdSchema },
  responses: {
    204: { description: "Announcement deleted" },
    400: validationError,
    401: unauthorized,
    403: forbidden,
    404: notFound,
  },
});

export function generateOpenApiDocument() {
  const generator = new OpenApiGeneratorV3(registry.definitions);

  return generator.generateDocument({
    openapi: "3.0.0",
    info: {
      title: "Announcements Board API",
      version: "1.0.0",
      description:
        "REST API for an announcements board with JWT auth (access 15m, refresh 7d, token rotation) and ownership checks",
    },
    servers: [{ url: "http://localhost:3000" }],
  });
}
