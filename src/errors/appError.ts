export class AppError extends Error {
    readonly name: string;
    readonly status: number;
    readonly isOperational: boolean;

    constructor(
        name: string,
        message: string,
        status = 500,
        isOperational = true,
        options?: { cause?: unknown },
    ) {
        super(message, options);
        this.name = name;
        this.status = status;
        this.isOperational = isOperational;
    }
}

export class ValidationError extends AppError {
    constructor(message: string) {
        super("ValidationError", message, 400, true);
    }
}

export class ConflictError extends AppError {
    constructor(message: string) {
        super("ConflictError", message, 409, true);
    }
}

export class NotFoundError extends AppError {
    constructor(message: string) {
        super("NotFoundError", message, 404, true);
    }
}
