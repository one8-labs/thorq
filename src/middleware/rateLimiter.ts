import rateLimit from "express-rate-limit";

export function rateLimiter() {
    return rateLimit({
        windowMs: 10 * 60 * 1000,
        limit: 4,
        standardHeaders: true,
        legacyHeaders: false,
        message: { success: false, error: "Too many requests. Please wait a bit and try again." },
    });
}
