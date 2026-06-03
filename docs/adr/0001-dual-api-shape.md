# Dual API Shape

Drizzle With exposes a standalone `createWithParser` API and a Drizzle-bound `drizzleWith(db)` API. The standalone API keeps the core parser usable in tests, wrappers, and codebases with explicit With types, while `drizzleWith(db)` provides Query Root ergonomics and Drizzle-specific type inference without making runtime behavior depend on Drizzle internals.
