import { HandlerRegistry } from "../registry";
import { apiCallHandler } from "./apiCall";
import { nodeHandler, pythonHandler } from "./scriptRunner";

// Register every job type's handler here. To add a worker for a new job type,
// write its handler in this folder, then add one `register` line below.
export function registerHandlers(registry: HandlerRegistry): HandlerRegistry {
    return registry
        .register("api_call", apiCallHandler)
        .register("py_fn_call", pythonHandler)
        .register("js_fn_call", nodeHandler);
}
